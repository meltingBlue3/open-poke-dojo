import { expect, test } from "vitest";
import { handRefs, type CardDefinition } from "@open-poke-dojo/engine";
import {
  active,
  attach,
  attack,
  cycle,
  evolve,
  hosts,
  invoke,
  pass,
  prints,
  prompt,
  resume,
  select,
  starter,
} from "./batch-fixture.js";
import { profile } from "./m52a-fixture.js";

const wall = "cn:990011";
const fixture = { ...profile, content: structuredClone(profile.content) };
const neutral = {
  gameplayId: "fixture-party-wall",
  definitionId: "fixture-party-wall.v1",
  name: "Fixture neutral target",
  category: "pokemon",
  basic: true,
  stage: "basic",
  hp: 500,
  attribute: 11,
  retreat: 1,
  weakness: null,
  resistance: null,
  abilities: [],
  attacks: [
    {
      id: "fixture.splash",
      name: "Splash",
      cost: [11],
      damage: 20,
      targets: { benchDamage: 10, all: true },
    },
  ],
} as unknown as CardDefinition;
fixture.content.definitions[neutral.gameplayId] = neutral;
fixture.content.prints[wall] = {
  gameplayId: neutral.gameplayId,
  printId: wall,
  formats: [fixture.rules.format!],
};
const psychic = "cn:14";
const start = starter(fixture, wall, psychic);
const tea = "F0319";

test.each([
  { attackingPrint: "cn:5205", attackId: "E1217", discardPrint: "cn:5217", turns: 3 },
  { attackingPrint: "cn:5217", attackId: "E0255", discardPrint: "cn:5205", turns: 2 },
  { attackingPrint: "cn:5206", attackId: "E0255", discardPrint: "cn:5205", turns: 2 },
])(
  "Mad Party $attackId counts cards sharing the printed attack name in discard",
  ({ attackingPrint, attackId, discardPrint, turns }) => {
    const teaActive = attackingPrint === "cn:5206";
    const opening = teaActive
      ? [attackingPrint, "cn:5207", discardPrint, "cn:5195", psychic, psychic]
      : [attackingPrint, "cn:5206", "cn:5207", discardPrint, "cn:5195", psychic, psychic];
    let s = start(opening, { benchA: teaActive ? [] : [1] });
    s = cycle(attach(s, psychic));
    const target = teaActive ? 0 : 1;
    s = evolve(s, "cn:5207", target);
    expect(hosts(s, tea)).toEqual([target]);
    const before = s.players.A.hand.length;
    s = invoke(s, tea, target);
    const p = prompt(s);
    const selectedPrints = handRefs(s, "A").flatMap((ref, i) =>
      p.options.includes(ref) ? [s.instances[s.players.A.hand[i]!]!.printId] : [],
    );
    expect(selectedPrints).toEqual([discardPrint]);
    s = select(s, discardPrint);
    expect(prints(s, s.players.A.discard)).toContain(discardPrint);
    expect(s.players.A.hand.length).toBe(before + 1);
    expect(hosts(s, tea)).toEqual([]);
    s = attach(s, psychic);
    if (turns === 3) s = attach(cycle(s), psychic);
    s = attack(s, attackId);
    expect(active(s, "B").damageCounters).toBe(2);
    resume(s);
  },
);

test("Tea Break is unavailable with no Pokemon bearing the Mad Party attack in hand", () => {
  let s = start(["cn:5206", "cn:5207", "cn:5195", psychic]);
  s = evolve(cycle(s), "cn:5207");
  expect(hosts(s, tea)).toEqual([]);
  resume(s);
});

test("Feebas heals itself by up to two counters without going negative", () => {
  let s = start(["cn:5195", psychic], { B: [wall, psychic] });
  s = pass(attach(s, psychic));
  s = attack(attach(s, psychic), "fixture.splash");
  expect(active(s).damageCounters).toBe(2);
  s = attack(s, "E0507");
  expect(active(s).damageCounters).toBe(0);
  expect(s.events).toContainEqual({
    type: "damageCountersRemoved",
    seat: "A",
    source: active(s).id,
    count: 2,
  });
  s = pass(s);
  s = attack(s, "E0507");
  expect(active(s).damageCounters).toBe(0);
  resume(s);
});

test("Milotic from the Bench heals active and every bench independently, including one-counter damage", () => {
  let s = start(["cn:5195", "cn:5195", "cn:5196", "cn:5206", psychic], {
    B: [wall, psychic],
    benchA: [1, 3],
  });
  s = pass(s);
  s = attack(attach(s, psychic), "fixture.splash");
  expect(active(s).damageCounters).toBe(2);
  expect(s.players.A.bench.map((e) => e.damageCounters)).toEqual([1, 1]);
  s = evolve(s, "cn:5196", 1);
  s = invoke(s, "F0353", 1);
  expect(active(s).damageCounters).toBe(0);
  expect(s.players.A.bench.map((e) => e.damageCounters)).toEqual([0, 0]);
  expect(s.events.filter((e) => e.type === "damageCountersRemoved").map((e) => e.count)).toEqual([
    2, 1, 1,
  ]);
  resume(s);
});
