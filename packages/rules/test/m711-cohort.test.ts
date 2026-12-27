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
P008.11371 P008.11371.v1 11371 12518 14020
P0444 P0444.v1 20063 22002
Y1180 Y1180.v1 11366 11533 12488 12502 13928 14046
Y1181.14732 Y1181.14732.v1 14732 14802 14812 14819 15282 16037 16115 16121
Y1181 Y1181.v1 11369 11534 12489 12512 13935 14047
Y1182 Y1182.v1 11372 11535 12490 12519 13939 14048
Y1196 Y1196.v1 11877 11965 11981 11991 13064 13133 16021 16124 16875
Y1201 Y1201.v1 11911 11969 11984 11992 13135 13964 14052
Y1244 Y1244.v1 12670 12795 12810 12818 13908 13934 14039 15468
Y1246 Y1246.v1 12679 12796 12811 12819 13938 14040 15469
Y1253 Y1253.v1 12763 12802 12814 13976 14045 16876 16911
Y1277 Y1277.v1 13206 13307 13320 13325 13944 14050 14100 14640
Y1282 Y1282.v1 13243 13309 13321 13326 13963 14051
Y1334 Y1334.v1 14685 14797 14811 14818 15982 19382
Y1383 Y1383.v1 16199 16378 16403 16417 17360 19355 19592
Y1442 Y1442.v1 17405 17591 17619 17633 19358 19559 19593
Y1444 Y1444.v1 17420 17592 17620 19366 19562 22373
Y1456 Y1456.v1 17513 17604 17627 17634 19219 19453 19578
Y1587 Y1587.v1 20064 20192 20220 20234 22003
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
type Pokemon = Extract<CardDefinition, { category: "pokemon" }>;
type Slot = { id: string; n: string; t?: string; sentinel?: string; cost: string; dmg: string };
const coverage = read("docs/specs/battle-rules/data/09-rule-coverage.json") as {
  printIndex: [number, string, string, string[], string[], string[], string][];
  rows: Slot[];
  noText: Slot[];
  variants: Slot[];
};
const faces = new Map(coverage.printIndex.map((p) => [p[0], p]));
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
    .sort((a, b) => a.p.printId - b.p.printId)
    .map(({ p, def }) => [
      p.printId,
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
    "d45ecb33dd65c86e270cc1062d9f7dcc42b01d0ec94f77e9d25cf7b463375852",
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

// Actual source-card identities, including both Charizard definitions. Quaxly/Quaxwell
// are checked for completeness, but Quaquaval ex is deliberately not admitted.
const chains = [
  [14732, "Y1181.14732", "火恐龙", "小火龙"],
  [11369, "Y1181", "火恐龙", "小火龙"],
  [12670, "Y1244", "蒂蕾喵", "新叶喵"],
  [12679, "Y1246", "炙烫鳄", "呆火鳄"],
  [12691, null, "涌跃鸭", "润水鸭"],
  [11366, "Y1180", "妙蛙草", "妙蛙种子"],
  [11372, "Y1182", "卡咪龟", "杰尼龟"],
  [14685, "Y1334", "尖牙陆鲨", "圆陆鲨"],
  [20064, "Y1587", "竹兰的尖牙陆鲨", "竹兰的圆陆鲨"],
] as const;
test.each(chains)(
  "stage2 print %s: both named Standard predecessors must exist, deferred stays excluded",
  (print, gid, stage1, base) => {
    const candidates = standardDefs.filter((d) => d.name === stage1 && d.stage === "stage1");
    expect(candidates.some((d) => d.evolvesFrom === base)).toBe(true);
    expect(standardDefs.some((d) => d.name === base && d.basic && d.stage === "basic")).toBe(true);
    if (!gid) {
      expect(standard.playablePrintIds).not.toContain(print);
      return;
    }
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
