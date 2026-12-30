import { expect, test } from "vitest";
import { type CardDefinition } from "@open-poke-dojo/engine";
import { basic, slot } from "./duel.js";
import { cardIndex, check, dummy, hit, pass, source, testGame } from "./m71-fixture.js";
import type { ScenarioStep } from "./table-scenarios.js";

const bench = (f: CardDefinition): ScenarioStep => ({
  handAct: (h, g) => ({ kind: "play", card: h(cardIndex(g, f)) }),
});
const spread = basic("spread", {
  hp: 600,
  attacks: [
    { id: "hit", name: "hit", cost: [], damage: 20, targets: { all: true, benchDamage: 20 } },
  ],
});
const pivot = basic("pivot", { hp: 600, retreat: 0 });
const recoil = basic("recoil", {
  hp: 600,
  attacks: [{ id: "hit", name: "hit", cost: [], damage: 20, recoil: { bench: 20 } }],
});
const counters = basic("counters", {
  hp: 600,
  attacks: [
    {
      id: "hit",
      name: "hit",
      cost: [],
      damage: 0,
      a5Effect: [{ kind: "allocate_damage_counters", zone: "bench", total: 2 }],
    },
  ],
});

test.each([false, true])(
  "printed fossil only protects itself on bench; suppress=%s",
  (suppress) => {
    const fossil = source("GC-001720"),
      tower = source("GC-001704");
    const mute: ScenarioStep = {
      handAct: (h, g) => ({ kind: "stadium", card: h(cardIndex(g, tower)) }),
    };
    const g = testGame(
      [dummy, dummy, fossil, tower],
      [bench(fossil), ...(suppress ? [mute] : []), pass, hit("hit")],
      { B: [spread], bench: { A: [1] } },
    );
    expect(g.s.players.A.active!.damageCounters).toBe(2);
    expect(g.s.players.A.bench.map((e) => e.damageCounters)).toEqual([2, suppress ? 2 : 0]);
  },
);
test("opposing attack damages the fossil in the active position; its intrinsic limits remain", () => {
  const fossil = source("GC-001720");
  const g = testGame(
    [pivot, fossil],
    [
      bench(fossil),
      { act: { kind: "retreat", bench: 0, discard: [] } },
      pass,
      hit("hit"),
      check((_, g) => expect(g.actions().some((a) => a.kind === "retreat")).toBe(false)),
    ],
    { B: [spread] },
  );
  expect(g.s.players.A.active!.damageCounters).toBe(2);
  expect(g.s.players.A.bench[0]!.damageCounters).toBe(2);
});
test("friendly recoil is damage from own Pokémon and is not blocked", () => {
  const fossil = source("GC-001720");
  const g = testGame([recoil, fossil], [bench(fossil), hit("hit")]);
  expect(g.s.players.A.bench[0]!.damageCounters).toBe(2);
});
test("placing counters bypasses the fossil's damage protection", () => {
  const fossil = source("GC-001720");
  const g = testGame(
    [dummy, fossil],
    [
      bench(fossil),
      pass,
      hit("hit"),
      { decide: ["B", { kind: "allocate_counters", allocations: [2] }] },
    ],
    { B: [counters] },
  );
  expect(g.s.players.A.bench[0]!.damageCounters).toBe(2);
});
test("opponent ability suppression also disables the fossil's passive", () => {
  const fossil = source("GC-001720");
  const muted = { ...spread, abilities: [slot("gas")] };
  const g = testGame([dummy, fossil], [bench(fossil), pass, hit("hit")], { B: [muted] });
  expect(g.s.players.A.bench[0]!.damageCounters).toBe(2);
});
