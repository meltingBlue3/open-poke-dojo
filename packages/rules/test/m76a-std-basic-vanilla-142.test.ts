import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { Energy, type CardDefinition, type EnergyAttributeCode } from "@open-poke-dojo/engine";
import { packageBodySchema } from "../../cards/src/index.js";
import { identity } from "./duel.js";
import { runCardScenario, type ScenarioStep } from "./table-scenarios.js";

// Checked-in membership: the delivery manifest and external SQLite are not CI inputs.
const ids = `
P001.14645 P010.21098 P0194.15988 P0228 P0263 P0315 P035.22190
P0554 P056.14303 P058.22369 P074.21117 P077.16778 P079.19368 P081.18625
P0906.11206 P0909.15610 P0912.13057 P0915.14349 P0915.16818 P0915.18057 P0917.13909
P0919.15601 P0919.16774 P0919.22177 P0921.14275 P0924.15083 P0926.13762 P0928.19971
P0932.17059 P0935.13910 P0935.16009 P0935.16781 P0935.17054 P0935.18603 P0938.15272
P0938.17445 P0942.13250 P0944.18695 P0948.15665 P0948.16776 P0948.16982 P0951.18585
P0955.14093 P0955.16796 P0960.14266 P0965.16813 P0967.16819 P0971.16798 P0974.14693
P1008.16794 P102.19338 P104.22200 P109.20764 P111.17478 P114.16167 P116.15613
P125.16241 P125.20017 P127.19340 P131.16783 P143.16817 P150.16795 P165.17380
P167.16171 P175.18643 P179.16790 P183.16784 P183.18646 P190.21139 P204.22171
P215.19442 P228.17408 P228.19443 P231.14718 P255.16202 P270.20733 P276.22208
P278.18027 P285.22172 P299.21882 P307.16282 P307.16800 P309.20024 P318.14683
P318.16221 P324.18021 P335.14344 P341.17431 P353.21123 P374.21125 P418.14259
P418.22184 P422.18613 P427.19483 P431.18049 P436.19457 P447.16802 P449.19429
P456.21113 P459.21115 P506.14345 P509.15677 P513.22178 P548.18017 P557.15594
P559.14742 P562.18656 P572.22210 P582.15622 P602.14703 P610.17528 P619.15657
P624.16806 P627.18733 P636.18022 P643.16780 P656.16786 P667.19361 P672.14241
P679.14322 P708.14663 P714.18738 P739.17492 P744.14308 P744.18042 P749.16291
P753.22175 P755.17394 P769.18663 P780.18053 P808.13255 P808.16811 P833.17437
P837.16293 P850.21108 P859.16979 P859.18692 P868.22197 P878.21135 Y1302
Y1302.16236 Y1595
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
    .sort((a, b) => a.print.printId - b.print.printId)
    .map(({ print: p, card: d }) => [
      p.printId,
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
    "8792a034553ed3463589bb518ef2741e073774f26ec97a80131cc7c8cb1e38f5",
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
  { attacker: "P010.21098", defender: "P0932.17059", slot: 0, damage: 40 }, // 20 × 2
  { attacker: "P0917.13909", defender: "P0965.16813", slot: 0, damage: 10 }, // 40 − 30
  { attacker: "P010.21098", defender: "P0965.16813", slot: 0, damage: 0 }, // max(0, 20 − 30)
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
  const a = load("P0263").card;
  const [first, second] = a.attacks;
  const e = energy(Energy.Grass);
  const game = runCardScenario({
    name: "choose both attack slots",
    A: [a, e, e],
    B: [load("P001.14645").card],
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

test.each(["P0919.15601", "P0955.14093", "P215.19442"])(
  "%s retreats without paying or discarding any energy",
  (gid) => {
    const zero = load(gid).card;
    expect(zero.retreat).toBe(0);
    const game = runCardScenario({
      name: "zero retreat",
      A: [zero, load("P010.21098").card],
      B: [load("P0932.17059").card],
      bench: { A: [1] },
      steps: [{ act: { kind: "retreat", bench: 0, discard: [] } }],
    });
    const layer = game.s.players.A.active!.layers[0]!;
    const id = game.s.instances[layer.card]!.printId;
    expect(game.config.content.prints[id]!.gameplayId).toBe("P010.21098");
    expect(game.s.players.A.discard).toEqual([]);
  },
);
