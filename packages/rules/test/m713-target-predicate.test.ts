import { expect, test } from "vitest";
import { advanceMatch, canonical, restoreMatch, type CardPredicate } from "@open-poke-dojo/engine";
import { basic } from "./duel.js";
import { dummy, hit, pass, testGame } from "./m71-fixture.js";
import type { ScenarioGame } from "./table-scenarios.js";

const damaged: CardPredicate = { kind: "hasDamageCounters", value: true };
const probe = basic("filtered-target probe", {
  attacks: [
    {
      id: "seed_bench",
      name: "Seed bench",
      cost: [],
      damage: 0,
      targets: { benchDamage: 10, all: true },
    },
    { id: "seed_active", name: "Seed active", cost: [], damage: 10 },
    {
      id: "snipe",
      name: "Snipe",
      cost: [],
      damage: 50,
      targets: { zone: "any_opponent", count: 2, predicate: damaged },
    },
    {
      id: "trait",
      name: "Trait",
      cost: [],
      damage: 0,
      targets: { benchDamage: 30, all: true, traits: ["ex"], predicate: damaged },
    },
  ],
});
const tagged = basic("tagged target", { ruleTags: ["ex"], hp: 200 });
const usual = basic("ordinary target", { hp: 200 });
const rivals = { B: [dummy, tagged, usual], bench: { B: [1, 2] } };

function target(g: ScenarioGame, slot: number) {
  return "A-" + g.prompt("A").generation + "-" + slot;
}
function rejected(g: ScenarioGame, slot: number) {
  const result = advanceMatch(
    g.s,
    {
      actorSeat: "A",
      commandId: "bad" + g.s.commitVersion,
      expectedPromptGeneration: g.prompt("A").generation,
      payload: { type: "decision", decision: { kind: "select_target", target: target(g, slot) } },
    },
    g.scripts,
  );
  expect(result.status).toBe("rejected");
}
function select(g: ScenarioGame, slot: number) {
  const decision = { kind: "select_target" as const, target: target(g, slot) };
  const cold = restoreMatch(JSON.parse(JSON.stringify(g.s)), g.config, g.scripts);
  expect(cold.status).toBe("restored");
  if (cold.status !== "restored") throw Error("failed waiting-point restore");
  const resumed = advanceMatch(
    cold.state,
    {
      actorSeat: "A",
      commandId: "d" + g.s.commitVersion,
      expectedPromptGeneration: g.prompt("A").generation,
      payload: { type: "decision", decision },
    },
    g.scripts,
  );
  g.decide("A", decision);
  expect(resumed.status).toBe("candidate");
  if (resumed.status !== "candidate") throw Error("failed waiting-point continuation");
  expect(canonical(resumed.state)).toBe(canonical(g.s));
  g.settle();
  g.audit();
}
test("A4 filters currently wounded opposing hosts and rejects full-health or repeated slots", () => {
  const g = testGame([probe], [hit("seed_bench"), pass, hit("snipe")], rivals);
  expect(g.prompt("A").options).toEqual([target(g, 1), target(g, 2)]);
  rejected(g, 0);
  select(g, 1);
  expect(g.prompt("A").options).toEqual([target(g, 2)]);
  rejected(g, 1);
  select(g, 2);
  expect(g.s.players.B.active!.damageCounters).toBe(0);
  expect(g.s.players.B.bench.map((e) => e.damageCounters)).toEqual([6, 6]);
});
test("A4 may select the active host when it alone meets the predicate, capping requested count", () => {
  const g = testGame([probe], [hit("seed_active"), pass, hit("snipe")], rivals);
  expect(g.prompt("A").options).toEqual([target(g, 0)]);
  rejected(g, 1);
  select(g, 0);
  expect(g.s.players.B.active!.damageCounters).toBe(6);
  expect(g.s.players.B.bench.map((e) => e.damageCounters)).toEqual([0, 0]);
});
test("A4 no eligible targets settles without a prompt or damage", () => {
  const g = testGame([probe], [hit("snipe")], rivals);
  expect(g.s.current).toBe("B");
  expect(g.s.next.type).toBe("action");
  expect(g.s.players.B.active!.damageCounters).toBe(0);
  expect(g.s.players.B.bench.map((e) => e.damageCounters)).toEqual([0, 0]);
});
test("bench-all target predicate intersects the legacy trait constraint", () => {
  const g = testGame([probe], [hit("seed_bench"), pass, hit("trait")], rivals);
  expect(g.s.players.B.active!.damageCounters).toBe(0);
  expect(g.s.players.B.bench.map((e) => e.damageCounters)).toEqual([4, 1]);
});
