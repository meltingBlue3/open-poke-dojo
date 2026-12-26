import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import { Energy, type CardDefinition, type EnergyAttributeCode } from "@open-poke-dojo/engine";
import { packageBodySchema } from "../../cards/src/index.js";
import { identity } from "./duel.js";
import { runCardScenario, type ScenarioStep } from "./table-scenarios.js";

// Checked-in membership: the delivery manifest and external SQLite are not CI inputs.
const ids = `
P0032 P0063 P013.11376 P0194.12742 P0218 P032.11395 P0374
P043.11406 P048.11411 P0532.22505 P0570 P072.11435 P081.12694 P0831
P086.11449 P0906 P0906.12668 P0909.11225 P0909.11851 P0912.11862
P0915.14767 P092.11455 P0921 P0928 P0935.13192 P0942 P0946.16194
P0955 P096.11459 P0960.15626 P0965 P0969 P0971.14300 P0974
P0974.20012 P0996 P100.13209 P116.11479 P147.11510 P147.14329 P161.20127
P179.13211 P204.13167 P215.13244 P223.14681 P228.11848 P228.13246 P231.17481
P246.15655 P246.16278 P278.13263 P296.12732 P320.20004 P325.12715 P396.12760
P443.14723 P447.11901 P453.11914 P459.13171 P495.22456 P498.22800 P501.22807
P522.22817 P527.22822 P529.22503 P540.22790 P551.11903 P554.22468 P559.22843
P568.22845 P574.22827 P577.22495 P585.22795 P597.14751 P597.22852 P619.22838
P624.11916 P627.22865 P629.22518 P636.17413 P669.11883 P682.18565 P692.11859
P714.13971 P722.11833 P739.13237 P744.11283 P757.12751 P769.13223 P808.16315
P810.17397 P840.18581 P843.11907 P848.11875 P868.17467 P878.12756 P878.17524
Y1579 Y395.11413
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
      .slice(0, x.card.gameplayId === "P0906" ? 2 : 1)
      .map((print) => ({ print, card: x.card })),
  );
  expect(new Set(ids).size).toBe(99);
  expect(new Set(primaryPrints.map((x) => x.print.printId)).size).toBe(100);
  expect(cohort.flatMap((x) => x.prints).length).toBeGreaterThanOrEqual(100);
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
    "e0365305d54f05a215cf8f4fd5b0e0eac1bdfba8456d4c15470053df8c4cf5d4",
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
  { attacker: "P0218", defender: "P0374", slot: 0, retreat: 2, damage: 40 }, // 20 × 2
  { attacker: "P296.12732", defender: "P0063", slot: 0, retreat: 3, damage: 10 }, // 40 − 30
  { attacker: "P810.17397", defender: "P0374", slot: 0, retreat: 1, damage: 0 }, // resistance floor
  { attacker: "P0906", defender: "P147.14329", slot: 1, retreat: 1, damage: 20 },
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

// All 100 source cards have retreat 1–3; P807 is an existing, unmodified external control.
test("existing zero-retreat Zeraora can switch to a Wave 2 bench Pokémon without paying", () => {
  const zero = load("P807").card;
  expect(zero.retreat).toBe(0);
  const game = runCardScenario({
    name: "zero retreat",
    A: [zero, load("P0218").card],
    B: [load("P0374").card],
    bench: { A: [1] },
    steps: [{ act: { kind: "retreat", bench: 0, discard: [] } }],
  });
  const layer = game.s.players.A.active!.layers[0]!;
  const id = game.s.instances[layer.card]!.printId;
  expect(game.config.content.prints[id]!.gameplayId).toBe("P0218");
  expect(game.s.players.A.discard).toEqual([]);
});
