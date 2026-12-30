import { comparePrintId, toCnSourceRow } from "../../cards/src/print-id.js";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { findScriptResolutionErrors, type CardDefinition } from "@open-poke-dojo/engine";
import { packageBodySchema } from "../../cards/src/index.js";
import { authoringInput } from "../../../tools/card-content/src/authoring.js";
import { deriveMembership } from "../../../tools/card-content/src/membership.js";
import { DEFAULT_RULE_SCRIPTS } from "../src/index.js";

// The first number in each row is the explicitly reviewed primary print.
// These 121 additional prints belong to 17 ex identities (one reused) and two predecessors.
const batch = `
GC-000026 GC-000026.v1 11371 12518 14020
GC-000100 GC-000100.v1 20063 22002
GC-001364 GC-001364.v1 11366 11533 12488 12502 13928 14046
GC-001366 GC-001366.v1 14732 14802 14812 14819 15282 16037 16115 16121
GC-001365 GC-001365.v1 11369 11534 12489 12512 13935 14047
GC-001367 GC-001367.v1 11372 11535 12490 12519 13939 14048
GC-001376 GC-001376.v1 11877 11965 11981 11991 13064 13133 16021 16124 16875
GC-001381 GC-001381.v1 11911 11969 11984 11992 13135 13964 14052
GC-001401 GC-001401.v1 12670 12795 12810 12818 13908 13934 14039 15468
GC-001406 GC-001406.v1 12679 12796 12811 12819 13938 14040 15469
GC-001413 GC-001413.v1 12763 12802 12814 13976 14045 16876 16911
GC-001432 GC-001432.v1 13206 13307 13320 13325 13944 14050 14100 14640
GC-001433 GC-001433.v1 13243 13309 13321 13326 13963 14051
GC-001473 GC-001473.v1 14685 14797 14811 14818 15982 19382
GC-001506 GC-001506.v1 16199 16378 16403 16417 17360 19355 19592
GC-001549 GC-001549.v1 17405 17591 17619 17633 19358 19559 19593
GC-001551 GC-001551.v1 17420 17592 17620 19366 19562 22373
GC-001559 GC-001559.v1 17513 17604 17627 17634 19219 19453 19578
GC-001665 GC-001665.v1 20064 20192 20220 20234 22003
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
type Pokemon = Extract<CardDefinition, { category: "pokemon" }>;
type Slot = { id: string; n: string; t?: string; sentinel?: string; cost: string; dmg: string };
const coverage = read("docs/specs/battle-rules/data/09-rule-coverage.json") as {
  printIndex: [number, string, string, string[], string[], string[], string][];
  rows: Slot[];
  noText: Slot[];
  variants: Slot[];
};
const faces = new Map(coverage.printIndex.map((p) => ["cn:" + p[0], p]));
const slots = new Map(
  [...coverage.rows, ...coverage.noText, ...coverage.variants].map((s) => [s.id, s]),
);
const cohort = batch.map(({ gid, id, prints }) => {
  const file = schema.parse(read("content/source/cards/" + gid + ".json"));
  const def = file.revisions.find((r) => r.definition.definitionId === id)!.definition;
  if (def.category !== "pokemon") throw Error("Not a Pokémon: " + gid);
  const selected = prints.map((n) => file.prints.find((p) => p.printId === n)!);
  return { def, gid, selected, id };
});
const comma = (s?: string) => s?.replaceAll("，", ",");
function damage(s: Slot) {
  if (s.dmg.endsWith("×")) return 0;
  if (s.dmg !== "none") return parseInt(s.dmg, 10);
  // This is the targeted Garchomp hit, whose amount is printed in the text field.
  const direct = /给对手的1只宝可梦,造成(\d+)伤害。/u.exec(comma(s.t) ?? "");
  return Number(direct?.[1] ?? 0);
}

test.each(cohort)(
  "$gid keeps exact print identity, all attack/ability slots, costs and G/H/I marks",
  ({ gid, def, selected, id }) => {
    expect(def.gameplayId).toBe(gid);
    expect(def.definitionId).toBe(id);
    expect(def.basic).toBe(def.stage === "basic");
    expect(def.prizes).toBe(def.ruleTags?.includes("ex") ? 2 : 1);
    for (const p of selected) {
      const [, name, category, ids, rules, , mark] = faces.get(p.printId)!;
      expect(p.gameplayId).toBe(gid);
      expect(def.name).toBe(name);
      expect(category).toBe("1");
      expect(["G", "H", "I"]).toContain(mark);
      expect(!!def.ruleTags?.includes("ex")).toBe(rules.includes("R07") || name.endsWith("ex"));
      expect(def.abilities.map((a) => a.id)).toEqual(ids.filter((id) => /^F\d/u.test(id)));
      expect(def.attacks.map((a) => a.id)).toEqual(ids.filter((id) => /^[DE]\d/u.test(id)));
      for (const a of def.abilities) {
        const s = slots.get(a.id)!;
        expect([a.name, comma(p.slotText?.[a.id])]).toEqual([s.n, comma(s.t)]);
      }
      for (const a of def.attacks) {
        const s = slots.get(a.id)!;
        expect([
          a.name,
          a.cost.join(",") || "0",
          a.damage,
          comma(p.slotText?.[a.id]) ?? "none",
        ]).toEqual([s.n, s.cost, damage(s), comma(s.t) ?? s.sentinel]);
      }
    }
  },
);

test("the 121-print cohort preserves independently extracted verbatim text, facts, identity and uniqueness", () => {
  // This digest is the normalized *derived* projection, NOT the raw seven-column SHA-256.
  // The source was freshly read via mode=ro&immutable=1 + PRAGMA query_only=ON.
  // Source projection combines raw detail's slot text, facts and tags with the reviewed binding.
  // Source and authored projections independently produced the same digest.
  const prints = cohort.flatMap(({ def, selected }) => selected.map((p) => ({ p, def })));
  const facts = (d: Pokemon) => [d.hp, d.attribute, d.retreat, d.stage, d.weakness, d.resistance];
  const rows = prints
    .sort((a, b) => comparePrintId(a.p.printId, b.p.printId))
    .map(({ p, def }) => [
      toCnSourceRow(p.printId),
      p.gameplayId,
      p.setCode,
      p.collectorNumber,
      p.text ?? null,
      def.attacks.map((a) => p.slotText?.[a.id] ?? null),
      def.abilities.map((a) => p.slotText?.[a.id] ?? null),
      facts(def),
      [...(def.ruleTags ?? [])].sort(),
    ]);
  expect(createHash("sha256").update(JSON.stringify(rows)).digest("hex")).toBe(
    "abd0764f46827cebcd682dcb7e68c3f3fc2021f92e0549ad99b3542f31f743cf",
  );
  expect(cohort).toHaveLength(19);
  expect(cohort.filter(({ def }) => def.ruleTags?.includes("ex"))).toHaveLength(17);
  expect(new Set(cohort.map(({ id }) => id)).size).toBe(19);
  expect(prints).toHaveLength(121);
  expect(new Set(prints.map(({ p }) => p.printId)).size).toBe(121);
  expect(new Set(prints.map(({ p }) => p.setCode + "/" + p.collectorNumber)).size).toBe(121);
  const bundle = {
    version: "m7.11",
    definitions: Object.fromEntries(cohort.map(({ def }) => [def.gameplayId, def])),
    prints: Object.fromEntries(
      prints.map(({ p, def }) => [p.printId, { ...p, gameplayId: def.gameplayId }]),
    ),
  };
  expect(findScriptResolutionErrors(bundle, undefined, DEFAULT_RULE_SCRIPTS)).toEqual([]);
});

const sourcePath = fileURLToPath(new URL("../../../content/source", import.meta.url));
const derived = deriveMembership(authoringInput(sourcePath), false);
const standard = derived.body.formats.find((f) => f.id === "standard")!;
const standardDefs = standard.effectiveDefinitions.flatMap(({ definitionId }) => {
  const d = derived.body.revisions.find(
    (r) => r.definition.definitionId === definitionId,
  )?.definition;
  return d?.category === "pokemon" ? [d] : [];
});

test("every controlled print is admitted with its exact definition in the derived Standard format and lock", () => {
  const playable = new Set(standard.playablePrintIds);
  const binding = new Map(standard.effectiveDefinitions.map((b) => [b.gameplayId, b.definitionId]));
  for (const { gid, selected, id } of cohort) {
    expect(binding.get(gid)).toBe(id);
    expect(selected.every((p) => playable.has(p.printId))).toBe(true);
  }
  expect(derived.lock.formats.find((f) => f.id === "standard")).toEqual(
    read("content/source/authoring.lock.json").formats.find(
      (f: { id: string }) => f.id === "standard",
    ),
  );
});

// M7.14 now closes the previously deferred Quaquaval ex chain.
const chains = [
  ["cn:14732", "GC-001366", "火恐龙", "小火龙"],
  ["cn:11369", "GC-001365", "火恐龙", "小火龙"],
  ["cn:12670", "GC-001401", "蒂蕾喵", "新叶喵"],
  ["cn:12679", "GC-001406", "炙烫鳄", "呆火鳄"],
  ["cn:12691", "GC-001410", "涌跃鸭", "润水鸭"],
  ["cn:11366", "GC-001364", "妙蛙草", "妙蛙种子"],
  ["cn:11372", "GC-001367", "卡咪龟", "杰尼龟"],
  ["cn:14685", "GC-001473", "尖牙陆鲨", "圆陆鲨"],
  ["cn:20064", "GC-001665", "竹兰的尖牙陆鲨", "竹兰的圆陆鲨"],
] as const;
test.each(chains)(
  "stage2 print %s: both named Standard predecessors must exist",
  (print, gid, stage1, base) => {
    const candidates = standardDefs.filter((d) => d.name === stage1 && d.stage === "stage1");
    expect(candidates.some((d) => d.evolvesFrom === base)).toBe(true);
    expect(standardDefs.some((d) => d.name === base && d.basic && d.stage === "basic")).toBe(true);
    expect(standard.playablePrintIds).toContain(print);
    const card = standardDefs.find((d) => d.gameplayId === gid)!;
    expect(card).toMatchObject({
      stage: "stage2",
      basic: false,
      evolvesFrom: stage1,
      skipFrom: base,
    });
  },
);
