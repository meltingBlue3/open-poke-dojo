import { attachmentOps, boardOps, combatOps, flowOps } from "../src/effects/operations.js";
import { expect, it } from "vitest";
import {
  attackBaseDamage,
  evaluateValueExpr,
  queryEffectiveRetreat,
  type ValueCondition,
  matchesCardPredicate,
  needsOpponentHandInspection,
  pokemon,
  type AttackSlotDefinition,
  type CardDefinition,
  type CardDefinitionId,
  type GameplayCardId,
  type MatchConfig,
  type ValueExpr,
} from "../src/index.js";
import { initial, fixtureTx, instanceId } from "./mutation-fixture.js";
import { attack } from "../src/lifecycle/attack.js";

function identity(name: string) {
  return { name, definitionId: name as CardDefinitionId, gameplayId: name as GameplayCardId };
}
const creature = {
  ...identity("Test creature"),
  category: "pokemon",
  basic: true,
  hp: 200,
  retreat: 1,
  attribute: 3,
  weakness: null,
  resistance: null,
  attacks: [],
  abilities: [],
} satisfies CardDefinition;
const energy = {
  ...identity("Twin"),
  category: "energy",
  basic: false,
  energyProfile: { units: [[3, 5], [3]] },
} satisfies CardDefinition;
const tool = {
  ...identity("Tool"),
  name: energy.name,
  category: "trainer",
  subtype: "pokemon_tool",
  requires: "none",
  effect: [],
} satisfies CardDefinition;
const stadium = {
  ...identity("Stadium"),
  category: "trainer",
  subtype: "stadium",
  requires: "none",
  effect: [],
} satisfies CardDefinition;
const basicEnergy = {
  ...identity("Single"),
  category: "energy",
  basic: true,
  provides: [5],
} satisfies CardDefinition;
const foe = {
  ...creature,
  ...identity("Rival"),
  ruleTags: ["future", "ex"],
} satisfies CardDefinition;
const cards = [creature, energy, tool, stadium, basicEnergy, foe];
const config: MatchConfig = {
  matchId: "expr",
  rules: { version: "test", deckSize: 60, benchSize: 5, prizeCount: 6, copyLimit: 4 },
  content: {
    version: "expr",
    prints: Object.fromEntries(
      cards.map((d, i) => [
        "cn:" + (i + 1),
        { printId: "cn:" + (i + 1), gameplayId: d.gameplayId },
      ]),
    ),
    definitions: Object.fromEntries(cards.map((d) => [d.gameplayId, d])),
  },
  decks: {
    A: [
      "cn:1",
      "cn:1",
      "cn:2",
      "cn:2",
      "cn:3",
      "cn:4",
      "cn:5",
      "cn:5",
      "cn:5",
      "cn:5",
      "cn:5",
      "cn:5",
      "cn:5",
    ],
    B: [
      "cn:6",
      "cn:6",
      "cn:6",
      "cn:5",
      "cn:3",
      "cn:4",
      "cn:5",
      "cn:5",
      "cn:5",
      "cn:5",
      "cn:5",
      "cn:5",
      "cn:5",
      "cn:5",
    ],
  },
  random: { version: "xoshiro128ss-v1", seed: [1, 2, 3, 4] },
};
const declared: AttackSlotDefinition = { id: "original", name: "Original", cost: [11], damage: 30 };
const a = (i: number) => instanceId("A", i),
  b = (i: number) => instanceId("B", i);
function fixture() {
  const s = initial(config),
    tx = fixtureTx(s),
    own = s.players.A,
    opponent = s.players.B;
  const take = (seat: "A" | "B") => s.players[seat].deck.shift()!;
  for (const seat of ["A", "B"] as const) {
    boardOps.placeOnBench(tx, seat, take(seat));
    s.players[seat].active = s.players[seat].bench.shift()!;
    boardOps.placeOnBench(tx, seat, take(seat));
  }
  boardOps.placeOnBench(tx, "B", take("B"));
  const user = own.active!,
    rival = opponent.active!;
  attachmentOps.bind(tx, take("A"), user, "deck");
  attachmentOps.bind(tx, take("A"), own.bench[0]!, "deck");
  attachmentOps.bind(tx, take("A"), user, "deck");
  attachmentOps.bind(tx, take("B"), rival, "deck");
  s.stadium = { owner: "A", card: take("A"), enteredAtCommit: s.commitVersion };
  user.damageCounters = 2;
  opponent.hand = opponent.deck.splice(0, 3);
  for (const seat of ["A", "B"] as const)
    s.players[seat].prizes = s.players[seat].deck
      .splice(0, seat === "A" ? 6 : 4)
      .map((card, slot) => ({ slot, card }));
  const ctx = { user, declared, seat: "A" as const };
  return { s, tx, ctx, evalExpr: (expr: ValueExpr) => evaluateValueExpr(s, ctx, expr) };
}

it("matches printed properties and nests all/any/not; uses the resolved form on the board", () => {
  expect(
    matchesCardPredicate(foe, {
      kind: "all",
      predicates: [
        { kind: "category", value: "pokemon" },
        { kind: "basic", value: true },
        { kind: "stage", value: "basic" },
        { kind: "attribute", value: 3 },
        { kind: "hasRuleBox", value: true },
        { kind: "hasTrait", value: "future" },
        { kind: "excludeTrait", value: "ancient" },
        { kind: "namePrefix", value: "Riv" },
        {
          kind: "not",
          predicate: {
            kind: "any",
            predicates: [
              { kind: "name", value: "Test creature" },
              { kind: "basic", value: false },
            ],
          },
        },
      ],
    }),
  ).toBe(true);
  expect(matchesCardPredicate(energy, { kind: "basic", value: false })).toBe(true);
  expect(matchesCardPredicate(tool, { kind: "basic", value: false })).toBe(false);
  expect(matchesCardPredicate(foe, { kind: "excludeTrait", value: "future" })).toBe(false);
  expect(
    matchesCardPredicate(
      { ...foe, stage: "stage2", basic: false },
      { kind: "stage", value: "stage2" },
    ),
  ).toBe(true);
  expect(
    matchesCardPredicate({ ...tool, hasRuleBox: true }, { kind: "hasRuleBox", value: true }),
  ).toBe(true);
  expect(matchesCardPredicate(creature, { kind: "hasRuleBox", value: false })).toBe(true);
  expect(matchesCardPredicate(tool, { kind: "stage", value: "basic" })).toBe(false);
  expect(matchesCardPredicate(foe, { kind: "all", predicates: [] })).toBe(true);
  expect(matchesCardPredicate(foe, { kind: "any", predicates: [] })).toBe(false);
  const { s, ctx } = fixture();
  s.config.content.definitions[creature.gameplayId] = { ...tool, asPokemon: foe };
  expect(matchesCardPredicate(pokemon(s, ctx.user), { kind: "name", value: foe.name })).toBe(true);
});

it("evaluates every scope and counts effective units separately from physical Energy cards", () => {
  const { s, evalExpr } = fixture(),
    before = JSON.stringify(s);
  const pairs: [ValueExpr, number][] = [
    [{ kind: "attached_energy_units", scope: "self" }, 2],
    [{ kind: "attached_energy_units", scope: "opponent_active", attribute: 3 }, 0],
    [{ kind: "attached_energy_units", scope: "both_active" }, 3],
    [{ kind: "attached_energy_units", scope: "both_active", attribute: 5 }, 2],
    [{ kind: "attached_energy_units", scope: "own_board", attribute: 3 }, 4],
    [{ kind: "attached_energy_cards", scope: "self" }, 1],
    [{ kind: "attached_energy_cards", scope: "own_board", name: "Twin" }, 2],
    [{ kind: "attached_energy_cards", scope: "self", name: "Single" }, 0],
    [{ kind: "damage_counters", scope: "self" }, 2],
    [{ kind: "bench_count", scope: "own" }, 1],
    [{ kind: "bench_count", scope: "opponent" }, 2],
    [{ kind: "bench_count", scope: "both" }, 3],
    [{ kind: "taken_prizes", scope: "opponent" }, 2],
    [{ kind: "hand_cards", scope: "opponent" }, 3],
    [
      { kind: "hand_cards", scope: "opponent", predicate: { kind: "category", value: "trainer" } },
      2,
    ],
    [{ kind: "surplus_energy" }, 1],
    [{ kind: "add", terms: [] }, 0],
  ];
  for (const [expr, expected] of pairs)
    expect(evalExpr(JSON.parse(JSON.stringify(expr))), expr.kind).toBe(expected);
  expect(JSON.stringify(s)).toBe(before);
  s.config.content.definitions[stadium.gameplayId] = { ...stadium, stadiumRule: "suppress_energy" };
  expect(evalExpr({ kind: "attached_energy_units", scope: "self", attribute: 3 })).toBe(0);
  expect(evalExpr({ kind: "attached_energy_units", scope: "self" })).toBe(1);
  expect(evalExpr({ kind: "attached_energy_cards", scope: "self", name: "Twin" })).toBe(1);
});

const hand: ValueExpr = { kind: "hand_cards", scope: "opponent" };
const handDelta: ValueExpr = {
  kind: "add",
  terms: [
    { kind: "const", value: 1 },
    {
      kind: "if",
      cond: { kind: "gte", expr: hand, min: 3 },
      then: { kind: "mul", factor: 4, expr: hand },
      else: { kind: "const", value: -2 },
    },
  ],
};
it("adds the authored delta once and stays relative to the supplied seat", () => {
  const { ctx, s, evalExpr } = fixture();
  const move: AttackSlotDefinition = {
    ...declared,
    damageExpr: handDelta,
  };
  expect(attackBaseDamage(s, ctx.user, move, declared)).toBe(43);
  expect(attackBaseDamage(s, ctx.user, declared, declared)).toBe(30);
  s.players.B.hand = [];
  expect(evalExpr(handDelta)).toBe(-1);
  const mirrored = { ...ctx, seat: "B" as const, user: s.players.B.active! };
  s.players.A.hand = [a(12)];
  expect(evaluateValueExpr(s, mirrored, hand)).toBe(1);
  expect(
    evaluateValueExpr(s, mirrored, { kind: "if", cond: { kind: "own_stadium" }, then: hand }),
  ).toBe(0);
});

it("uses the effective declared cost, not the copied body's cost, for surplus", () => {
  const { ctx, s } = fixture();
  const body: AttackSlotDefinition = {
    ...declared,
    cost: [],
    damageExpr: {
      kind: "if",
      cond: { kind: "gte", expr: { kind: "surplus_energy" }, min: 1 },
      then: { kind: "const", value: 80 },
    },
  };
  const expensive: AttackSlotDefinition = { ...declared, cost: [11, 11, 11] };
  expect(evaluateValueExpr(s, { ...ctx, declared: expensive }, { kind: "surplus_energy" })).toBe(
    -1,
  );
  expect(attackBaseDamage(s, ctx.user, body, expensive)).toBe(30);
  const alternate: AttackSlotDefinition = {
    ...expensive,
    alternateCost: { when: "opponent_trait" as const, trait: "future", cost: [11] },
  };
  expect(attackBaseDamage(s, ctx.user, body, alternate)).toBe(110);
});

it("detects every nested hand read (including conditions and unchosen branches)", () => {
  for (const damageExpr of [
    hand,
    handDelta,
    { kind: "if", cond: { kind: "gte", expr: hand, min: 3 }, then: { kind: "const", value: 0 } },
    {
      kind: "if",
      cond: { kind: "own_stadium" },
      then: { kind: "const", value: 1 },
      else: { kind: "mul", factor: 1, expr: hand },
    },
    { kind: "if", cond: { kind: "own_stadium" }, then: hand },
  ] satisfies ValueExpr[])
    expect(needsOpponentHandInspection({ ...declared, damageExpr })).toBe(true);
  expect(
    needsOpponentHandInspection({
      ...declared,
      damageExpr: { kind: "bench_count", scope: "opponent" },
    }),
  ).toBe(false);
  expect(needsOpponentHandInspection(declared)).toBe(false);
});

it("runs typed damageExpr through the attack lifecycle, inspecting once before damage", () => {
  const { s, tx, ctx } = fixture();
  pokemon(s, ctx.user).attacks = [{ ...declared, damageExpr: handDelta }];
  attack(tx, declared.id);
  const inspections = s.events.filter((e) => e.type === "cardsInspected");
  expect(inspections).toEqual([{ type: "cardsInspected", seat: "A", cards: [b(4), b(5), b(6)] }]);
  const hit = s.events.find((e) => e.type === "damage");
  expect(hit).toMatchObject({ trace: { D1: 43 } });
  expect(s.events.indexOf(inspections[0]!)).toBeLessThan(s.events.indexOf(hit!));
});

it("queries effective retreat for Active only and follows movement history", () => {
  const { s, tx, ctx, evalExpr } = fixture();
  const own = s.players.A,
    rival = s.players.B;
  s.config.content = {
    ...s.config.content,
    definitions: {
      ...s.config.content.definitions,
      [stadium.gameplayId]: {
        ...stadium,
        staticModifiers: [
          { kind: "retreat_delta", delta: 2, scope: "both_boards", activeOnly: true },
        ],
      },
    },
  };
  expect(evalExpr({ kind: "effective_retreat", scope: "opponent_active" })).toBe(3);
  expect(queryEffectiveRetreat(s, own.active!)).toBe(3);
  expect(queryEffectiveRetreat(s, rival.bench[0]!)).toBe(1);
  expect(queryEffectiveRetreat(s, own.bench[0]!)).toBe(1);
  s.turn = 2;
  s.events.push({ type: "window", window: "T0", seat: "A", turn: 2 });
  const moved: ValueExpr = {
    kind: "if",
    cond: { kind: "moved_to_active_this_turn" },
    then: { kind: "const", value: 1 },
  };
  expect(evalExpr(moved)).toBe(0);
  boardOps.swap(tx, "B", 0, "bench", { source: "trainer" });
  boardOps.activate(tx, "A");
  expect(evalExpr(moved)).toBe(0);
  boardOps.swap(tx, "A", 0, "bench", { source: "trainer" });
  boardOps.retreat(tx, 0, []);
  const activated = s.progress.activeSince.A;
  boardOps.activate(tx, "A");
  s.events.length = 0;
  expect(s.progress.activeSince.A).toBeGreaterThan(activated);
  expect(own.active!.movedToActiveTurn).toBe(2);
  expect(evalExpr(moved)).toBe(1);
  expect(evaluateValueExpr(s, { ...ctx, user: own.bench[0]! }, moved)).toBe(0);
});

it("filters knockout facts by the previous opposing turn, damage cause and top card", () => {
  const { s, tx, evalExpr } = fixture();
  const condition: ValueCondition = {
    kind: "lost_on_last_opponent_turn",
    byAttackDamage: true,
    predicate: { kind: "attribute", value: 3 },
  };
  const expr: ValueExpr = { kind: "if", cond: condition, then: { kind: "const", value: 90 } };
  expect(evalExpr(expr)).toBe(0);
  flowOps.turn(tx, "B");
  s.checkpointOrigin = "effect";
  combatOps.knockout(tx, "A");
  boardOps.promote(tx, "A", 0);
  s.checkpointOrigin = "checkup";
  combatOps.knockout(tx, "A");
  flowOps.turn(tx, "A");
  const record = { victimSeat: "A", topCard: a(0), byAttackDamage: false } as const;
  expect(s.previousTurn).toEqual({ turn: 1, seat: "B", knockouts: [record] });
  expect(s.turnKnockouts).toEqual([]);
  expect(evalExpr(expr)).toBe(0);
  const losses = s.previousTurn!.knockouts;
  losses.push({ ...record, byAttackDamage: true, topCard: a(2) });
  expect(evalExpr(expr)).toBe(0);
  losses.push({ ...record, byAttackDamage: true });
  s.events.length = 0;
  expect(evalExpr(expr)).toBe(90);
  s.turnKnockouts.push(...losses);
  flowOps.turn(tx, "A");
  expect(evalExpr(expr)).toBe(0);
});
