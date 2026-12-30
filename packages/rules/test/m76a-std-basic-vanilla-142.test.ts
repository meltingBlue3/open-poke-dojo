import { comparePrintId, toCnSourceRow } from "../../cards/src/print-id.js";
import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import { Energy, type CardDefinition, type EnergyAttributeCode } from "@open-poke-dojo/engine";
import { cohortShard, evidenceOwner } from "./helpers/silver-cohorts.js";
import { identity } from "./duel.js";
import { runCardScenario, type ScenarioStep } from "./table-scenarios.js";

// Checked-in membership: the delivery manifest and external SQLite are not CI inputs.
const ids = `
GC-000002 GC-000029 GC-000051 GC-000057 GC-000068 GC-000073 GC-000080
GC-000119 GC-000123 GC-000134 GC-000153 GC-000158 GC-000168 GC-000173
GC-000193#11206 GC-000206 GC-000218 GC-000226 GC-000230 GC-000231 GC-000234
GC-000239 GC-000240 GC-000241 GC-000251 GC-000259 GC-000263 GC-000268
GC-000279 GC-000284 GC-000287 GC-000288 GC-000289 GC-000291 GC-000298
GC-000300 GC-000312 GC-000316 GC-000322 GC-000323 GC-000324 GC-000335
GC-000343 GC-000346 GC-000365 GC-000375 GC-000386 GC-000395 GC-000401
GC-000457 GC-000474 GC-000478 GC-000483 GC-000485 GC-000489 GC-000494
GC-000508 GC-000510 GC-000514 GC-000522 GC-000532 GC-000543 GC-000555
GC-000556 GC-000563 GC-000570 GC-000577 GC-000579 GC-000586 GC-000602
GC-000619 GC-000637 GC-000638 GC-000642 GC-000657 GC-000666 GC-000671
GC-000674 GC-000687 GC-000698 GC-000708 GC-000709 GC-000715 GC-000719
GC-000720 GC-000727 GC-000740 GC-000745 GC-000753 GC-000772 GC-000799
GC-000800 GC-000804 GC-000811 GC-000813 GC-000817 GC-000826 GC-000831
GC-000839 GC-000842 GC-000879 GC-000884 GC-000890 GC-000932 GC-000945
GC-000950 GC-000955 GC-000967 GC-000981 GC-001008 GC-001024 GC-001038
GC-001050 GC-001056 GC-001071 GC-001082 GC-001095 GC-001112 GC-001118
GC-001129 GC-001153 GC-001159 GC-001176 GC-001185 GC-001186 GC-001189
GC-001192 GC-001193 GC-001213 GC-001225 GC-001240 GC-001242 GC-001270
GC-001273 GC-001297 GC-001305 GC-001306 GC-001313 GC-001323 GC-001450
GC-001451 GC-001673
`
  .trim()
  .split(/\s+/u);
function load(id: string) {
  const parsed = cohortShard(id);
  const revision = parsed.revisions.find((r) => r.definition.definitionId === parsed.gid + ".v1");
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
    expect([0, 1, 2, 3]).toContain(card.retreat);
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

test("all 142 primary prints match the independent SQLite field projection", () => {
  // Reprints may be appended at integration; only the representative first print is pinned.
  const primaryPrints = cohort.flatMap((x) =>
    x.prints.slice(0, 1).map((print) => ({ print, card: x.card })),
  );
  const allPrints = cohort.flatMap((x) => x.prints);
  expect(new Set(ids).size).toBe(142);
  expect(new Set(primaryPrints.map((x) => x.print.printId)).size).toBe(142);
  expect(allPrints.length).toBeGreaterThanOrEqual(142);
  for (const [retreat, count] of [
    [0, 3],
    [1, 93],
    [2, 34],
    [3, 12],
  ] as const) {
    expect(cohort.filter((x) => x.card.retreat === retreat)).toHaveLength(count);
  }
  const rows = primaryPrints
    .sort((a, b) => comparePrintId(a.print.printId, b.print.printId))
    .map(({ print: p, card: d }) => [
      toCnSourceRow(p.printId),
      evidenceOwner(p),
      d.name,
      p.setCode,
      p.collectorNumber,
      d.hp,
      d.attribute,
      d.weakness,
      d.resistance,
      d.retreat,
      // The historical projection records Bronze's 20. M7.22b checks the corrected 10.
      d.attacks.map((a) => [
        a.name,
        a.cost,
        p.printId === "cn:11206" && a.id === "D0070" ? 20 : a.damage,
      ]),
    ]);
  expect(createHash("sha256").update(JSON.stringify(rows)).digest("hex")).toBe(
    "c3f8f929ffc05077127da88cf49454d2860b537c234cff5efb0c8951bce29c5b",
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
  { attacker: "GC-000029", defender: "GC-000279", slot: 0, damage: 40 }, // 20 × 2
  { attacker: "GC-000234", defender: "GC-000375", slot: 0, damage: 10 }, // 40 − 30
  { attacker: "GC-000029", defender: "GC-000375", slot: 0, damage: 0 }, // max(0, 20 − 30)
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
  const game = runCardScenario({ name: a.name, A: [a, ...energies], B: [b], steps });
  expect(game.s.players.B.active!.damageCounters * 10).toBe(sample.damage);
});

test("the same Zigzagoon switches from its first attack to its second on its next turn", () => {
  const a = load("GC-000068").card;
  const [first, second] = a.attacks;
  const e = energy(Energy.Grass);
  const game = runCardScenario({
    name: "choose both attack slots",
    A: [a, e, e],
    B: [load("GC-000002").card],
    steps: [
      attach,
      { act: { kind: "attack", attack: first!.id } },
      { check: (s) => expect(s.players.B.active!.damageCounters).toBe(1) },
      pass,
      attach,
      { act: { kind: "attack", attack: second!.id } },
    ],
  });
  expect(game.s.players.B.active!.damageCounters).toBe(3);
});

test.each(["GC-000239", "GC-000343", "GC-000619"])(
  "%s retreats without paying or discarding any energy",
  (gid) => {
    const zero = load(gid).card;
    expect(zero.retreat).toBe(0);
    const game = runCardScenario({
      name: "zero retreat",
      A: [zero, load("GC-000029").card],
      B: [load("GC-000279").card],
      bench: { A: [1] },
      steps: [{ act: { kind: "retreat", bench: 0, discard: [] } }],
    });
    const layer = game.s.players.A.active!.layers[0]!;
    const id = game.s.instances[layer.card]!.printId;
    expect(game.config.content.prints[id]!.gameplayId).toBe("GC-000029");
    expect(game.s.players.A.discard).toEqual([]);
  },
);
