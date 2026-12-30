import { comparePrintId, toCnSourceRow } from "../../cards/src/print-id.js";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "vitest";
import { findScriptResolutionErrors, type CardDefinition } from "@open-poke-dojo/engine";
import { cardFace } from "../../cards/src/index.js";
import { cohortShard, evidenceOwner } from "./helpers/silver-cohorts.js";
import { authoringInput } from "../../../tools/card-content/src/authoring.js";
import { deriveMembership } from "../../../tools/card-content/src/membership.js";
import { DEFAULT_RULE_SCRIPTS } from "../src/index.js";
import { cohortEvidence, printProjectionSha256, printCount } from "./m712-cohort-evidence.js";

const read = (f: string) =>
  JSON.parse(readFileSync(new URL("../../../" + f, import.meta.url), "utf8"));
type Pokemon = Extract<CardDefinition, { category: "pokemon" }>;
type Slot = { id: string; n: string; t?: string; sentinel?: string; cost: string; dmg: string };
const coverage = read("docs/specs/battle-rules/data/09-rule-coverage.json") as {
  printIndex: [number, string, string, string[], string[], string[], string][];
  rows: Slot[];
  noText: Slot[];
  variants: Slot[];
};
const index = new Map(coverage.printIndex.map((p) => ["cn:" + p[0], p]));
const slots = new Map(
  [...coverage.rows, ...coverage.noText, ...coverage.variants].map((s) => [s.id, s]),
);
const cohort = cohortEvidence.map(({ gid: cohortKey, id, prints, parent, base }) => {
  const file = cohortShard(cohortKey);
  const gid = file.gid;
  const def = file.revisions.find((r) => r.definition.definitionId === id)?.definition;
  if (!def || (def.category !== "pokemon" && !def.asPokemon))
    throw Error("not a Pokémon or a fossil: " + gid);
  const selected = prints.map((print) => {
    const p = file.prints.find((x) => x.printId === "cn:" + print);
    if (!p) throw Error("missing print " + print);
    return p;
  });
  return { def, gid, selected, id, parent, base };
});
const sourcePath = fileURLToPath(new URL("../../../content/source", import.meta.url));
const derived = deriveMembership(authoringInput(sourcePath), false);
const standard = derived.body.formats.find((f) => f.id === "standard")!;
const revisions = new Map<string, CardDefinition>(
  derived.body.revisions.map((r) => [r.definition.definitionId, r.definition]),
);
const playable = new Set(standard.playablePrintIds);
const binding = new Map(standard.effectiveDefinitions.map((r) => [r.gameplayId, r.definitionId]));
const standardPokemon = standard.effectiveDefinitions.flatMap(({ definitionId }) => {
  const d = revisions.get(definitionId);
  const f = d?.category === "pokemon" ? d : d?.asPokemon;
  return f ? [f] : [];
});
const comma = (s?: string) => s?.replaceAll("，", ",");
const digest = (x: unknown) => createHash("sha256").update(JSON.stringify(x)).digest("hex");

function assertAttackSlots(
  d: Pokemon,
  p: (typeof cohort)[number]["selected"][number],
  ids: string[],
) {
  // The catalog may have historically grouped ASCII/fullwidth-comma variants.
  // Check the meaning and costs against its slot IDs; the separate raw SQLite
  // projection hash below is the stricter exact original face, not normalized.
  const attackIds = ids.filter((id) => /^[DE]\d/u.test(id));
  expect(d.attacks).toHaveLength(attackIds.length);
  for (const [i, a] of d.attacks.entries()) {
    const slot = slots.get(attackIds[i]!)!;
    expect([a.name, a.cost.join(",") || "0", comma(p.slotText?.[a.id]) ?? "none"]).toEqual([
      slot.n,
      slot.cost,
      comma(slot.t) ?? slot.sentinel,
    ]);
    // A matched primary print should keep the catalog slot identifier. Variants
    // are allowed to have distinct IDs in the catalog, not distinct gameplay.
    if (a.id !== attackIds[i]!) {
      const ownSlot = slots.get(a.id);
      if (ownSlot)
        expect([ownSlot.n, ownSlot.cost, comma(ownSlot.t) ?? ownSlot.sentinel]).toEqual([
          slot.n,
          slot.cost,
          comma(slot.t) ?? slot.sentinel,
        ]);
      else expect(a.id).toMatch(/^atk\.\d+\.\d+$/u);
    }
  }
}

function assertEvolution(d: Pokemon, parent: string | null, base: string | null) {
  expect(d.basic).toBe(d.stage === "basic");
  expect(d.evolvesFrom ?? null).toBe(parent);
  expect(d.skipFrom ?? null).toBe(base);
  if (d.stage === "basic") return;
  if (d.stage === "stage1") {
    expect(standardPokemon.some((p) => p.basic && p.name === parent)).toBe(true);
    return;
  }
  expect(d.stage).toBe("stage2");
  expect(
    standardPokemon.some(
      (p) => p.stage === "stage1" && p.name === parent && p.evolvesFrom === base,
    ),
  ).toBe(true);
  expect(standardPokemon.some((p) => p.basic && p.name === base)).toBe(true);
}

const pokemonCohort = cohort.filter(
  (entry): entry is typeof entry & { def: Pokemon } => entry.def.category === "pokemon",
);
test.each(pokemonCohort)(
  "$gid keeps exact identity, print slot costs & text, G/H/I admission and a complete evolution chain",
  ({ gid, id, def, selected, parent, base }) => {
    expect(def.gameplayId).toBe(gid);
    expect(def.definitionId).toBe(id);
    expect(def.prizes).toBe(1);
    expect(def.ruleTags ?? []).not.toContain("ex");
    expect(binding.get(gid)).toBe(id);
    expect(selected.every((p) => playable.has(p.printId))).toBe(true);
    assertEvolution(def, parent, base);
    for (const p of selected) {
      const [, name, category, ids, , , mark] = index.get(p.printId)!;
      expect([p.gameplayId, def.name, category]).toEqual([gid, name, "1"]);
      expect(["G", "H", "I"]).toContain(mark);
      const abilities = ids.filter((id) => /^F\d/u.test(id));
      expect(def.abilities).toHaveLength(abilities.length);
      for (const [i, a] of def.abilities.entries()) {
        const slot = slots.get(abilities[i]!)!;
        expect(a.id).toBe(abilities[i]!);
        expect([a.name, comma(p.slotText?.[a.id])]).toEqual([slot.n, comma(slot.t)]);
      }
      assertAttackSlots(def, p, ids);
    }
  },
);

test("the reviewed fossil predecessor keeps its separate trainer printing and playable Pokémon form", () => {
  const fossil = cohort.find(({ gid }) => gid === "GC-001720")!;
  const d = fossil.def;
  expect(d.category).toBe("trainer");
  if (d.category !== "trainer") throw Error("wrong fossil category");
  expect(d.subtype).toBe("item");
  expect(d.asPokemon).toMatchObject({
    name: "古老的羽毛化石",
    hp: 60,
    attribute: 11,
    retreat: 0,
    stage: "basic",
    basic: true,
    cannotRetreat: true,
    immuneConditions: true,
    weakness: null,
    resistance: null,
    attacks: [],
    prizes: 1,
  });
  expect(d.asPokemon?.abilities.map(({ id, name }) => [id, name])).toEqual([["T0405", "羽毛守护"]]);
  expect(fossil.selected.map((p) => p.printId)).toEqual(["cn:22870"]);
  expect(fossil.selected[0]?.slotText?.T0405).toBe(
    "只要这只宝可梦在备战区，就不会受到对手宝可梦的招式的伤害。",
  );
  expect(playable.has("cn:22870")).toBe(true);
  expect(binding.get(fossil.gid)).toBe(fossil.id);
});

type Print = (typeof cohort)[number]["selected"][number];
function projectedRow(p: Print, d: CardDefinition) {
  const face = cardFace(d, p, ["standard"]);
  const mon = d.category === "pokemon" ? d : d.asPokemon!;
  // Fields of the print rendering, independently anchored to the source rows.
  // No call to card-batch's template matcher or sameDefinition, and no SQLite
  // needed when this regression runs in CI.
  return [
    toCnSourceRow(face.printId),
    evidenceOwner(face),
    face.name,
    face.setCode,
    face.collectorNumber,
    face.hp,
    face.attribute,
    face.retreat,
    face.stage,
    mon.weakness ? [mon.weakness.attribute, mon.weakness.factor] : null,
    mon.resistance ? [mon.resistance.attribute, mon.resistance.amount] : null,
    // Bronze omitted the future tag on 17366. M7.22b checks its live binding separately.
    p.printId === "cn:17366" ? [] : [...face.ruleTags].sort(),
    p.text ?? null,
    face.attacksSummary.map((a) => [a.name, a.cost, a.damage, a.text]),
    face.abilitiesSummary.map((a) => [a.name, a.text]),
  ];
}
test("all M7.12 independent projected print faces, numeric facts, texts and identities match the exact raw-source digest", () => {
  const selected = cohort
    .flatMap(({ def, selected }) => selected.map((p) => ({ p, def })))
    .sort((a, b) => comparePrintId(a.p.printId, b.p.printId));
  expect(cohort.length).toBeGreaterThan(0);
  expect(selected).toHaveLength(printCount);
  expect(new Set(cohortEvidence.map(({ gid }) => gid)).size).toBe(cohort.length);
  expect(new Set(cohort.map(({ id }) => id)).size).toBe(cohort.length - 1);
  expect(new Set(selected.map(({ p }) => p.printId)).size).toBe(printCount);
  expect(new Set(selected.map(({ p }) => p.setCode + "/" + p.collectorNumber)).size).toBe(
    printCount,
  );
  expect(digest(selected.map(({ p, def }) => projectedRow(p, def)))).toBe(printProjectionSha256);
  const bundle = {
    version: "m7.12",
    definitions: Object.fromEntries(cohort.map(({ def }) => [def.gameplayId, def])),
    prints: Object.fromEntries(
      selected.map(({ p, def }) => [p.printId, { ...p, gameplayId: def.gameplayId }]),
    ),
  };
  expect(findScriptResolutionErrors(bundle, undefined, DEFAULT_RULE_SCRIPTS)).toEqual([]);
});

test("the derived Standard lock includes the complete cohort", () => {
  expect(derived.lock.formats.find((f) => f.id === "standard")).toEqual(
    read("content/source/authoring.lock.json").formats.find(
      (f: { id: string }) => f.id === "standard",
    ),
  );
});
