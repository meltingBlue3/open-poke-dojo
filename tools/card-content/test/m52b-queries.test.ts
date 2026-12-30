import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import { readMatch, type CardDefinition, type MatchState } from "@open-poke-dojo/engine";
import { act, hand } from "./match.js";
import {
  active,
  attack,
  attach,
  cycle,
  pass,
  promote,
  resume,
  starter,
  take,
  target,
} from "./batch-fixture.js";
import { profile } from "./m52a-fixture.js";

const fixture = { ...profile, content: structuredClone(profile.content) };
const wall = "cn:990021",
  grassVictim = "cn:990022",
  waterVictim = "cn:990023";
const anchor = "cn:5184",
  milotic = "cn:5197",
  mine = "cn:5234",
  dragapult = "cn:5208";
const grass = "cn:10",
  water = "cn:12",
  psychic = "cn:14";

function addBasic(printId: string, attribute: number, hp: number, retreat: number) {
  const id = "fixture." + printId;
  const card = {
    definitionId: id + ".v1",
    gameplayId: id,
    name: id,
    category: "pokemon",
    basic: true,
    stage: "basic",
    attribute,
    hp,
    retreat,
    weakness: null,
    resistance: null,
    abilities: [],
    attacks: [
      { id: "fixture.damage", name: "Damage", cost: [], damage: 10 },
      {
        id: "fixture.counter",
        name: "Counter",
        cost: [],
        damage: 0,
        a5Effect: [
          { kind: "select_target", side: "opponent", zone: "active" },
          { kind: "place_counter", count: 1 },
        ],
      },
      {
        id: "fixture.poison",
        name: "Poison",
        cost: [],
        damage: 0,
        a5Effect: [{ kind: "condition", side: "opponent", spec: { kind: "poison" } }],
      },
    ],
  } as unknown as CardDefinition;
  fixture.content.definitions[id] = card;
  fixture.content.prints[printId] = {
    printId,
    gameplayId: card.gameplayId,
    formats: [fixture.rules.format!],
  };
}
addBasic(wall, 11, 500, 2);
addBasic(grassVictim, 1, 10, 0);
addBasic(waterVictim, 3, 10, 0);
const start = starter(fixture, wall, psychic);

function lastDamage(s: MatchState) {
  const hit = s.events.findLast((e) => e.type === "damage");
  if (!hit || hit.type !== "damage") throw Error("missing damage event");
  return hit.trace.D1;
}

test.each([
  [grassVictim, "fixture.damage", 120, true],
  [waterVictim, "fixture.damage", 30, true],
  [grassVictim, "fixture.counter", 30, false],
  [grassVictim, "fixture.poison", 30, false],
] as const)("Rage Anchor distinguishes prior loss %s by %s", (victim, move, expected, marked) => {
  let s = start([victim, anchor, grass], { benchA: [1] });
  s = pass(attach(s, grass, 1));
  s = attack(s, move);
  if (move === "fixture.counter" && s.stack.length) s = target(s, 0);
  const knockedOut = s.events.findLast((e) => e.type === "knockout");
  expect(knockedOut?.type === "knockout" && !!knockedOut.byAttackDamage).toBe(marked);
  if (move === "fixture.poison") expect(knockedOut).toMatchObject({ origin: "checkup" });
  s = resume(promote(take(s, "B"), "A"));
  expect(s.current).toBe("A");
  s = resume(attack(s, "E3510"));
  expect(lastDamage(s)).toBe(expected);
});

test("Milotic V uses Galar Mine's effective Active-only retreat cost in damage and all projected views", () => {
  let s = start([milotic, grassVictim, mine, water, water, water], {
    B: [wall, waterVictim],
    benchA: [1],
    benchB: [1],
  });
  s = act(s, { kind: "stadium", card: hand(s, "A", mine) });
  for (const observer of [
    { role: "player", seat: "A" },
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const) {
    const v = readMatch(s, observer, DEFAULT_RULE_SCRIPTS);
    if (!("players" in v)) throw Error("expected board projection");
    for (const p of [v.players.A, v.players.B]) {
      expect(p.active).toMatchObject({ retreatCost: 4 });
      expect(p.bench[0]).toMatchObject({ retreatCost: 0 });
    }
  }
  s = attach(cycle(attach(cycle(attach(s, water)), water)), water);
  s = resume(attack(s, "E3785"));
  expect(lastDamage(s)).toBe(210);
  expect(active(s, "B").damageCounters).toBe(21);
});

test.each([false, true])("Dragapult V detects a same-turn move from Bench: %s", (moved) => {
  let s = moved
    ? start([grassVictim, dragapult, psychic, psychic], { benchA: [1] })
    : start([dragapult, psychic, psychic]);
  const target = moved ? 1 : 0;
  s = attach(cycle(attach(s, psychic, target)), psychic, target);
  if (moved) s = act(s, { kind: "retreat", bench: 0, discard: [] });
  s = resume(attack(s, "E2573"));
  expect(lastDamage(s)).toBe(moved ? 140 : 60);
});
