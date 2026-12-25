import { expect, it } from "vitest";
import {
  attackBaseDamage,
  compileLegacyDamageBonus,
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
import { initial, Mutation, instanceId } from "../src/effects/mutate.js";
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
      cards.map((d, i) => [i + 1, { printId: i + 1, gameplayId: d.gameplayId }]),
    ),
    definitions: Object.fromEntries(cards.map((d) => [d.gameplayId, d])),
  },
  decks: {
    A: [1, 1, 2, 2, 3, 4, 5, 5, 5, 5, 5, 5, 5],
    B: [6, 6, 6, 5, 3, 4, 5, 5, 5, 5, 5, 5, 5, 5],
  },
  random: { version: "xoshiro128ss-v1", seed: [1, 2, 3, 4] },
};
const declared: AttackSlotDefinition = { id: "original", name: "Original", cost: [11], damage: 30 };
const a = (i: number) => instanceId("A", i),
  b = (i: number) => instanceId("B", i);
function fixture() {
  const s = initial(config),
    m = new Mutation(s),
    own = s.players.A,
    opponent = s.players.B;
  const take = (seat: "A" | "B") => s.players[seat].deck.shift()!;
  for (const seat of ["A", "B"] as const) {
    m.placeOnBench(seat, take(seat));
    s.players[seat].active = s.players[seat].bench.shift()!;
    m.placeOnBench(seat, take(seat));
  }
  m.placeOnBench("B", take("B"));
  const user = own.active!,
    rival = opponent.active!;
  m.bind(take("A"), user, "deck");
  m.bind(take("A"), own.bench[0]!, "deck");
  m.bind(take("A"), user, "deck");
  m.bind(take("B"), rival, "deck");
  s.stadium = { owner: "A", card: take("A"), enteredAtCommit: s.commitVersion };
  user.damageCounters = 2;
  opponent.hand = opponent.deck.splice(0, 3);
  for (const seat of ["A", "B"] as const)
    s.players[seat].prizes = s.players[seat].deck
      .splice(0, seat === "A" ? 6 : 4)
      .map((card, slot) => ({ slot, card }));
  const ctx = { user, declared, seat: "A" as const };
  return { s, m, ctx, evalExpr: (expr: ValueExpr) => evaluateValueExpr(s, ctx, expr) };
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
it("adds the authored delta once, honors its precedence, and stays relative to the supplied seat", () => {
  const { ctx, s, evalExpr } = fixture();
  const move: AttackSlotDefinition = {
    ...declared,
    damageExpr: handDelta,
    damageBonus: { kind: "self_counters", per: 100 },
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

type Legacy = NonNullable<AttackSlotDefinition["damageBonus"]>;
const legacyCases = {
  own_attached_named: [{ kind: "own_attached_named", name: "Twin", per: 10 }, 20],
  own_board_energy: [{ kind: "own_board_energy", attribute: 3, per: 10 }, 40],
  opponent_taken_prizes: [{ kind: "opponent_taken_prizes", per: 10 }, 20],
  opponent_trait: [{ kind: "opponent_trait", trait: "future", damage: 25 }, 25],
  own_stadium: [{ kind: "own_stadium", damage: 40 }, 40],
  self_energy: [{ kind: "self_energy", attribute: 3, per: 10 }, 20],
  self_counters: [{ kind: "self_counters", per: 10 }, 20],
  opponent_bench: [{ kind: "opponent_bench", per: 10 }, 20],
  both_benches: [{ kind: "both_benches", per: 10 }, 30],
  opponent_hand_trainers: [{ kind: "opponent_hand_trainers", per: 10 }, 20],
  both_active_energy: [{ kind: "both_active_energy", per: 10 }, 30],
  opponent_energy: [{ kind: "opponent_energy", per: 10 }, 10],
  extra_energy: [{ kind: "extra_energy", units: 1, damage: 40 }, 40],
} satisfies { [K in Legacy["kind"]]: [Legacy & { kind: K }, number] };

it.each(Object.values(legacyCases))(
  "compiles %j and preserves its zero boundary",
  (bonus, delta) => {
    const { ctx, s, evalExpr } = fixture(),
      expr = compileLegacyDamageBonus(30, bonus);
    expect(evalExpr(expr)).toBe(30 + delta);
    expect(attackBaseDamage(s, ctx.user, { ...declared, damageBonus: bonus }, declared)).toBe(
      30 + delta,
    );
    const opponent = s.players.B;
    ctx.user.attachments = [];
    ctx.user.damageCounters = 0;
    s.players.A.bench = [];
    opponent.bench = [];
    opponent.hand = [];
    opponent.active!.attachments = [];
    s.stadium = null;
    delete s.config.content.definitions[foe.gameplayId]!.ruleTags;
    opponent.prizes = Array.from({ length: 6 }, (_, slot) => ({ slot, card: b(slot + 7) }));
    expect(evalExpr(expr)).toBe(30);
  },
);

it("uses the effective declared cost, not the copied body's cost, for surplus", () => {
  const { ctx, s } = fixture();
  const body: AttackSlotDefinition = {
    ...declared,
    cost: [],
    damageBonus: { kind: "extra_energy", units: 1, damage: 80 },
  };
  const expensive: AttackSlotDefinition = { ...declared, cost: [11, 11, 11] };
  expect(evaluateValueExpr(s, { ...ctx, declared: expensive }, { kind: "surplus_energy" })).toBe(
    -1,
  );
  expect(attackBaseDamage(s, ctx.user, body, expensive)).toBe(30);
  const alternate: AttackSlotDefinition = {
    ...expensive,
    altCostIfOpponentTrait: { trait: "future", cost: [11] },
  };
  expect(attackBaseDamage(s, ctx.user, body, alternate)).toBe(110);
});

it("detects every nested hand read (including conditions and unchosen branches) and legacy inspection", () => {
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
      damageBonus: { kind: "opponent_hand_trainers", per: 1 },
    }),
  ).toBe(true);
  expect(
    needsOpponentHandInspection({
      ...declared,
      damageExpr: { kind: "bench_count", scope: "opponent" },
    }),
  ).toBe(false);
  expect(needsOpponentHandInspection(declared)).toBe(false);
});

it("runs typed damageExpr through the attack lifecycle, inspecting once before damage", () => {
  const { s, m, ctx } = fixture();
  pokemon(s, ctx.user).attacks = [{ ...declared, damageExpr: handDelta }];
  attack(m, declared.id);
  const inspections = s.events.filter((e) => e.type === "cardsInspected");
  expect(inspections).toEqual([{ type: "cardsInspected", seat: "A", cards: [b(4), b(5), b(6)] }]);
  const hit = s.events.find((e) => e.type === "damage");
  expect(hit).toMatchObject({ trace: { D1: 43 } });
  expect(s.events.indexOf(inspections[0]!)).toBeLessThan(s.events.indexOf(hit!));
});

it("queries effective retreat for Active only and follows movement history", () => {
  const { s, ctx, evalExpr } = fixture();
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
  s.events.push({ type: "switched", seat: "B" });
  expect(evalExpr(moved)).toBe(0);
  s.events.push({ type: "switched", seat: "A" });
  expect(evalExpr(moved)).toBe(1);
  expect(evaluateValueExpr(s, { ...ctx, user: own.bench[0]! }, moved)).toBe(0);
});

it("filters knockout evidence by previous opponent turn, origin, cause and card predicate", () => {
  const { s, evalExpr } = fixture();
  s.turn = 3;
  s.events.push({ type: "window", window: "T0", seat: "B", turn: 2 });
  const condition: ValueCondition = {
    kind: "lost_on_last_opponent_turn",
    byAttackDamage: true,
    predicate: { kind: "attribute", value: 3 },
  };
  const expr: ValueExpr = { kind: "if", cond: condition, then: { kind: "const", value: 90 } };
  const knockout = {
    type: "knockout",
    seat: "A",
    origin: "attack",
    card: a(0),
    knockoutId: s.events.length,
    prizes: 1,
  } as const;
  expect(evalExpr(expr)).toBe(0);
  s.events.push(knockout);
  expect(evalExpr(expr)).toBe(0);
  s.events.push({ ...knockout, byAttackDamage: true, card: a(2) });
  expect(evalExpr(expr)).toBe(0);
  s.events.push({ ...knockout, byAttackDamage: true, origin: "checkup" });
  expect(evalExpr(expr)).toBe(0);
  s.events.push({ ...knockout, byAttackDamage: true });
  expect(evalExpr(expr)).toBe(90);
  s.turn++;
  expect(evalExpr(expr)).toBe(0);
});
