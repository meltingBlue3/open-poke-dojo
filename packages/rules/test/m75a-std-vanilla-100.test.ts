import { comparePrintId, toCnSourceRow } from "../../cards/src/print-id.js";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { Energy, type CardDefinition, type EnergyAttributeCode } from "@open-poke-dojo/engine";
import { packageBodySchema } from "../../cards/src/index.js";
import { identity } from "./duel.js";
import { runCardScenario, type ScenarioStep } from "./table-scenarios.js";

// Checked-in membership: the delivery manifest and external SQLite are not CI inputs.
const ids = `
GC-000009 GC-000020 GC-000033 GC-000048 GC-000056 GC-000074 GC-000084
GC-000095 GC-000104 GC-000112 GC-000131 GC-000152 GC-000171 GC-000183
GC-000189 GC-000193 GC-000196 GC-000204 GC-000205 GC-000217
GC-000227 GC-000242 GC-000248 GC-000265 GC-000283 GC-000310 GC-000318
GC-000341 GC-000361 GC-000366 GC-000372 GC-000387 GC-000393 GC-000399
GC-000403 GC-000431 GC-000441 GC-000493 GC-000538 GC-000539 GC-000547
GC-000569 GC-000601 GC-000617 GC-000626 GC-000635 GC-000636 GC-000643
GC-000648 GC-000649 GC-000673 GC-000696 GC-000722 GC-000728 GC-000787
GC-000821 GC-000824 GC-000833 GC-000841 GC-000874 GC-000875 GC-000877
GC-000903 GC-000908 GC-000913 GC-000922 GC-000934 GC-000939 GC-000952
GC-000961 GC-000972 GC-000976 GC-000986 GC-001002 GC-001003 GC-001040
GC-001048 GC-001057 GC-001060 GC-001070 GC-001115 GC-001133 GC-001137
GC-001158 GC-001164 GC-001175 GC-001184 GC-001194 GC-001211 GC-001241
GC-001244 GC-001279 GC-001286 GC-001292 GC-001312 GC-001321 GC-001322
GC-001660 GC-001762
`
  .trim()
  .split(/\s+/u);
const shard = packageBodySchema.pick({ prints: true, revisions: true });
function load(id: string) {
  const file = new URL(`../../../content/source/cards/${id}.json`, import.meta.url);
  const parsed = shard.parse(JSON.parse(readFileSync(file, "utf8")));
  const revision = parsed.revisions.find((r) => r.definition.definitionId === id + ".v1");
  if (!revision || revision.definition.category !== "pokemon")
    throw Error("Missing Pokémon: " + id);
  const prints = parsed.prints;
  return { print: prints[0]!, prints, card: revision.definition };
}
const cohort = ids.map(load);
test.each(cohort)(
  "vanilla card $print.gameplayId obeys the basic fixed-damage contract",
  ({ print, card }) => {
    expect(card.gameplayId).toBe(print.gameplayId);
    expect(card.definitionId).toBe(print.gameplayId + ".v1");
    expect(card.name.trim()).not.toBe("");
    expect(print.collectorNumber).toMatch(/^(?:\d+ )?\d+\/(?:\d+|SV-P)$/u);
    expect(print.setCode).toBeTruthy();
    expect(card.basic).toBe(true);
    expect(card.stage).toBe("basic");
    expect(card.prizes).toBe(1);
    expect(card.ruleTags).toEqual([]);
    expect(card.abilities).toEqual([]);
    expect(card.hp).toBeGreaterThan(0);
    expect(card.hp % 10).toBe(0);
    expect([1, 2, 3]).toContain(card.retreat);
    expect(card.attacks.length).toBeGreaterThan(0);
    for (const a of card.attacks) {
      expect(Object.keys(a).sort()).toEqual(["cost", "damage", "id", "name"]);
      expect(a.name.trim()).not.toBe("");
      expect(a.id).toMatch(/^D\d+$/u);
      expect(a.damage).toBeGreaterThan(0);
      expect(a.damage % 10).toBe(0);
      expect(a.cost.length).toBeGreaterThan(0);
      expect(a.cost.every((e) => Object.values(Energy).includes(e))).toBe(true);
    }
  },
);

test("all 100 primary prints match the independent SQLite field projection", () => {
  const primaryPrints = cohort.flatMap((x) =>
    x.prints
      .slice(0, x.card.gameplayId === "GC-000193" ? 2 : 1)
      .map((print) => ({ print, card: x.card })),
  );
  expect(new Set(ids).size).toBe(99);
  expect(new Set(primaryPrints.map((x) => x.print.printId)).size).toBe(100);
  expect(cohort.flatMap((x) => x.prints).length).toBeGreaterThanOrEqual(100);
  const rows = primaryPrints
    .sort((a, b) => comparePrintId(a.print.printId, b.print.printId))
    .map(({ print: p, card: d }) => [
      toCnSourceRow(p.printId),
      p.gameplayId,
      d.name,
      p.setCode,
      p.collectorNumber,
      d.hp,
      d.attribute,
      d.weakness,
      d.resistance,
      d.retreat,
      d.attacks.map((a) => [a.name, a.cost, a.damage]),
    ]);
  expect(createHash("sha256").update(JSON.stringify(rows)).digest("hex")).toBe(
    "e52ac06e7b1748d7521d97e0296a2d95b1ccada438160c4c2d663520e111ccfd",
  );
});

function energy(attribute: EnergyAttributeCode): CardDefinition {
  return {
    ...identity("basic-energy-" + attribute),
    category: "energy",
    basic: true,
    provides: [attribute],
  };
}
const pass: ScenarioStep = { act: { kind: "pass" } };
const attach: ScenarioStep = { handAct: (hand) => ({ kind: "attach", card: hand(0), target: 0 }) };
const samples = [
  { attacker: "GC-000056", defender: "GC-000084", slot: 0, retreat: 2, damage: 40 }, // 20 × 2
  { attacker: "GC-000696", defender: "GC-000020", slot: 0, retreat: 3, damage: 10 }, // 40 − 30
  { attacker: "GC-001244", defender: "GC-000084", slot: 0, retreat: 1, damage: 0 }, // resistance floor
  { attacker: "GC-000193", defender: "GC-000539", slot: 1, retreat: 1, damage: 20 },
];
test.each(samples)("$attacker attack $slot against $defender deals $damage", (sample) => {
  const a = load(sample.attacker).card,
    b = load(sample.defender).card,
    attack = a.attacks[sample.slot]!;
  const energies = attack.cost.map((c) => energy(c === Energy.Colorless ? a.attribute : c));
  const steps: ScenarioStep[] = energies.flatMap((_, i) =>
    i === 0 ? [attach] : [pass, pass, attach],
  );
  steps.push({ act: { kind: "attack", attack: attack.id } });
  expect(a.retreat).toBe(sample.retreat);
  const game = runCardScenario({ name: a.name, A: [a, ...energies], B: [b], steps });
  expect(game.s.players.B.active!.damageCounters * 10).toBe(sample.damage);
});

// All 100 source cards have retreat 1–3; GC-001236 is an existing, unmodified external control.
test("existing zero-retreat Zeraora can switch to a Wave 2 bench Pokémon without paying", () => {
  const zero = load("GC-001236").card;
  expect(zero.retreat).toBe(0);
  const game = runCardScenario({
    name: "zero retreat",
    A: [zero, load("GC-000056").card],
    B: [load("GC-000084").card],
    bench: { A: [1] },
    steps: [{ act: { kind: "retreat", bench: 0, discard: [] } }],
  });
  const layer = game.s.players.A.active!.layers[0]!;
  const id = game.s.instances[layer.card]!.printId;
  expect(game.config.content.prints[id]!.gameplayId).toBe("GC-000056");
  expect(game.s.players.A.discard).toEqual([]);
});
