import { comparePrintId, parsePrintRanges, toCnSourceRow } from "../../cards/src/print-id.js";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { findScriptResolutionErrors } from "@open-poke-dojo/engine";
import { packageBodySchema } from "../../cards/src/index.js";
import { DEFAULT_RULE_SCRIPTS } from "../src/index.js";

// Gameplay Card, Card Definition, primary Card Print followed by admitted reprints.
// The historical shards already contain other prints and can acquire more later.
const batch = `
GC-001388 GC-001388.v1 11941 21868
GC-001396 GC-001396.v1 11953 12633
GC-001397 GC-001397.v1 11954
GC-001805 GC-001805.v1 12773 13625 16840 16949 18299
GC-001417 GC-001417.v1 12777 12804
GC-001419 GC-001419.v1 12779 12806
GC-001421 GC-001421.v1 12782 19549 19550
GC-001441 GC-001441.v1 13285 17269 19548
GC-001443 GC-001443.v1 13287 13313
GC-001446 GC-001446.v1 13290 13316
GC-001449 GC-001449.v1 13293 15586
GC-001459 GC-001459.v1 14355 22154
GC-001462 GC-001462.v1 14358 18179
GC-001464 GC-001464.v1 14360 14387 19547
GC-001466 GC-001466.v1 14362 14389
GC-001469 GC-001469.v1 14366 14404
GC-001476 GC-001476.v1 14773 15250
GC-001480 GC-001480.v1 14779 14806 15258
GC-001481 GC-001481.v1 14780 14807 14815
GC-001500 GC-001500.v1 15710 15735
GC-001502 GC-001502.v1 15712 15737 15745 16925 16957 18349 19533
GC-001532 GC-001532.v1 16360 16397 16413
GC-001534 GC-001534.v1 16362 16399 22168
GC-001539 GC-001539.v1 16367 17638
GC-001543 GC-001543.v1 16857
GC-001569 GC-001569.v1 17556 21085
GC-001583 GC-001583.v1 17570 17611 17629
GC-001584 GC-001584.v1 17572 17613
GC-001588 GC-001588.v1 17577 17618
GC-001591 GC-001591.v1 17579 19230
GC-001611 GC-001611.v1 18747 21082
GC-001613 GC-001613.v1 18749 20899
GC-001877 GC-001877.v1 18760 18834
GC-001624 GC-001624.v1 18762 20744
GC-001631 GC-001631.v1 18769 18806 18823
GC-001634 GC-001634.v1 18771 18808
GC-001652 GC-001652.v1 19519 19546 22165
GC-001677 GC-001677.v1 20140 21081
GC-001680 GC-001680.v1 20144 21084 22157
GC-001683 GC-001683.v1 20148 22035
GC-001685 GC-001685.v1 20150 22036 22366
GC-001686 GC-001686.v1 20151 22038
GC-001693 GC-001693.v1 20159 20207 20228 22053
GC-001694 GC-001694.v1 20160 20208 20229 22055
GC-001695 GC-001695.v1 20161 20209 22056
GC-001696 GC-001696.v1 20162 20210 20230 22057
`
  .trim()
  .split("\n")
  .map((row) => {
    const [gid, id, ...prints] = row.split(" ");
    return { gid: gid!, id: id!, prints: prints.map((n) => "cn:" + n) };
  });
const read = (file: string) =>
  JSON.parse(readFileSync(new URL("../../../" + file, import.meta.url), "utf8"));
const schema = packageBodySchema.pick({ prints: true, revisions: true });
type TextRow = { id: string; c: string; t: string };
const coverage = read("docs/specs/battle-rules/data/09-rule-coverage.json") as {
  printIndex: [number, string, string, string[], unknown[], unknown[], string][];
  rows: TextRow[];
  variants: TextRow[];
};
const faces = new Map(coverage.printIndex.map((p) => ["cn:" + p[0], p]));
const bodies = new Map([...coverage.rows, ...coverage.variants].map((r) => [r.id, r]));
const categories = {
  item: "物品",
  supporter: "支援者",
  stadium: "竞技场",
  pokemon_tool: "宝可梦道具",
};
const normalize = (s: string) => s.normalize("NFKC").replace(/[\s|]/gu, "");
const cohort = batch.map(({ gid, id, prints }) => {
  const file = schema.parse(read("content/source/cards/" + gid + ".json"));
  const def = file.revisions.find((r) => r.definition.definitionId === id)!.definition;
  const selected = prints.map((n) => file.prints.find((p) => p.printId === n)!);
  return { def, gid, selected };
});
const lock = read("content/source/authoring.lock.json") as {
  formats: { id: string; playablePrints: string }[];
};
const standard = new Set(
  parsePrintRanges([lock.formats.find((f) => f.id === "standard")!.playablePrints], 100000),
);
test.each(cohort)(
  "$gid keeps the correct printing, text variant and Standard membership",
  ({ gid, def, selected }) => {
    expect(def.gameplayId).toBe(gid);
    for (const p of selected) {
      const [, name, category, slots, , , mark] = faces.get(p.printId)!;
      expect(p.gameplayId).toBe(gid);
      expect(def.name).toBe(name);
      expect(category).toBe(def.category === "energy" ? "3" : "2");
      expect(["G", "H", "I"]).toContain(mark);
      expect(slots).toHaveLength(1);
      const row = bodies.get(slots[0]!)!;
      expect(row.c).toBe(def.category === "trainer" ? categories[def.subtype] : "特殊能量");
      // The last field of a Trainer is its use reminder. Keep all granted attack fields.
      const text = def.category === "trainer" ? p.text!.split("|").slice(0, -1).join("|") : p.text!;
      expect(normalize(text)).toBe(normalize(row.t));
      expect(standard.has(p.printId)).toBe(true);
    }
  },
);
test("printed identities and verbatim text match the independently reviewed source", () => {
  // Raw detail fields, including the reminders and whitespace omitted by the matrix.
  const rows = cohort
    .flatMap((c) => c.selected)
    .sort((a, b) => comparePrintId(a.printId, b.printId))
    .map((p) => [toCnSourceRow(p.printId), p.gameplayId, p.setCode, p.collectorNumber, p.text]);
  expect(createHash("sha256").update(JSON.stringify(rows)).digest("hex")).toBe(
    "0a3c09b05cb00e655ba186627c9c2667c63e3e40aaa36ab3b7cfaf735ffebfcb",
  );
});
test("the batch has 46 identities and 71 distinct additional printings with resolved behavior IDs", () => {
  const cards = cohort.map((c) => c.def),
    prints = cohort.flatMap((c) => c.selected);
  expect(cards.filter((c) => c.category === "energy" && !c.basic)).toHaveLength(2);
  expect(cards.filter((c) => c.category === "trainer")).toHaveLength(44);
  expect(new Set(cards.map((c) => c.gameplayId)).size).toBe(46);
  expect(new Set(cards.map((c) => c.definitionId)).size).toBe(46);
  expect(prints).toHaveLength(117);
  expect(new Set(prints.map((p) => p.printId)).size).toBe(117);
  expect(new Set(prints.map((p) => p.setCode + "/" + p.collectorNumber)).size).toBe(117);
  const bundle = {
    version: "m7.10",
    definitions: Object.fromEntries(cards.map((c) => [c.gameplayId, c])),
    prints: Object.fromEntries(
      cohort.flatMap(({ def, selected }) =>
        selected.map((p) => [p.printId, { ...p, gameplayId: def.gameplayId }]),
      ),
    ),
  };
  expect(findScriptResolutionErrors(bundle, undefined, DEFAULT_RULE_SCRIPTS)).toEqual([]);
});
