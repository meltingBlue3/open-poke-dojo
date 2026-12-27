import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { findScriptResolutionErrors } from "@open-poke-dojo/engine";
import { packageBodySchema } from "../../cards/src/index.js";
import { DEFAULT_RULE_SCRIPTS } from "../src/index.js";

// Gameplay Card, Card Definition, primary Card Print followed by admitted reprints.
// The historical shards already contain other prints and can acquire more later.
const batch = `
Y1209 Y1209.v1 11941 21868
Y1217 Y1217.v1 11953 12633
Y1218 N0003.1 11954
Y521 T0508 12773 13625 16840 16949 18299
Y1258 Y1258.v1 12777 12804
Y1260 Y1260.v1 12779 12806
Y1262 Y1262.v1 12782 19549 19550
Y1293 Y1293.v1 13285 17269 19548
Y1295 Y1295.v1 13287 13313
Y1298 Y1298.v1 13290 13316
Y1301 Y1301.v1 13293 15586
Y1317 Y1317.v1 14355 22154
Y1320 Y1320.v1 14358 18179
Y1322 Y1322.v1 14360 14387 19547
Y1324 Y1324.v1 14362 14389
Y1327 Y1327.v1 14366 14404
Y1345 Y1345.v1 14773 15250
Y1350 Y1350.v1 14779 14806 15258
Y1351 Y1351.v1 14780 14807 14815
Y1376 Y1376.v1 15710 15735
Y1378 T0015 15712 15737 15745 16925 16957 18349 19533
Y1420 Y1420.v1 16360 16397 16413
Y1422 Y1422.v1 16362 16399 22168
Y1427 Y1427.v1 16367 17638
Y1432 Y1432.v1 16857
Y1468 Y1468.v1 17556 21085
Y1482 Y1482.v1 17570 17611 17629
Y1484 Y1484.v1 17572 17613
Y1488 Y1488.v1 17577 17618
Y1490 Y1490.v1 17579 19230
Y1518 Y1518.v1 18747 21082
Y1520 Y1520.v1 18749 20899
Y94 Y94.v1 18760 18834
Y1532 Y1532.v1 18762 20744
Y1539 Y1539.v1 18769 18806 18823
Y1541 Y1541.v1 18771 18808
Y1566 Y1566.v1 19519 19546 22165
Y1604 Y1604.v1 20140 21081
Y1607 Y1607.v1 20144 21084 22157
Y1611 Y1611.v1 20148 22035
Y1613 Y1613.v1 20150 22036 22366
Y1614 Y1614.v1 20151 22038
Y1621 Y1621.v1 20159 20207 20228 22053
Y1622 Y1622.v1 20160 20208 20229 22055
Y1623 Y1623.v1 20161 20209 22056
Y1624 Y1624.v1 20162 20210 20230 22057
`
  .trim()
  .split("\n")
  .map((row) => {
    const [gid, id, ...prints] = row.split(" ");
    return { gid: gid!, id: id!, prints: prints.map(Number) };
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
const faces = new Map(coverage.printIndex.map((p) => [p[0], p]));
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
const standard = lock.formats
  .find((f) => f.id === "standard")!
  .playablePrints.split(",")
  .map((r) => r.split("..").map(Number));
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
      expect(standard.some(([lo, hi]) => lo! <= p.printId && p.printId <= (hi ?? lo!))).toBe(true);
    }
  },
);
test("printed identities and verbatim text match the independently reviewed source", () => {
  // Raw detail fields, including the reminders and whitespace omitted by the matrix.
  const rows = cohort
    .flatMap((c) => c.selected)
    .sort((a, b) => a.printId - b.printId)
    .map((p) => [p.printId, p.gameplayId, p.setCode, p.collectorNumber, p.text]);
  expect(createHash("sha256").update(JSON.stringify(rows)).digest("hex")).toBe(
    "d66f42d36195cd8ce8e3a73b45721e0cd76630814f793866599e74c2265f771f",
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
