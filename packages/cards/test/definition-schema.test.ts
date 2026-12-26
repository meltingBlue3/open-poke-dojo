import { createHash } from "node:crypto";
import { expect, test } from "vitest";
import {
  ABILITY_RULES,
  ABILITY_MECHANICS,
  RULE_TAGS,
  STADIUM_RULES,
  TRAINER_REQUIREMENTS,
  CONDITION_KINDS,
  MODIFIER_KINDS,
  MODIFIER_DURATIONS,
  MODIFIER_SCOPES,
  EFFECT_NODE_KINDS,
  advanceMatch,
  createMatch,
  handRefs,
  queryEffectiveMaxHP,
  createBehaviorSet,
  type CardBehaviorSet,
  type CardPredicate,
  type ValueExpr,
  type ValueCondition,
  type StaticModifierSpec,
  type MatchState,
  type SeatId,
  type Decision,
} from "@open-poke-dojo/engine";
import {
  buildPackage,
  readPackage,
  cardPredicate,
  valueExpr,
  staticModifier,
  effectNode,
} from "../src/index.js";
import { checkEffectWork, definition } from "../src/package/definition.js";
import { packageEffectKinds } from "../src/package/schema-effects.js";

const basic = { kind: "basic", value: true } as const;
const one = { kind: "const", value: 1 } as const;
type Cases<T extends { kind: string }> = { [K in T["kind"]]: T & { kind: K } };

test("the schema covers the registered effect kinds except engine-owned continuations", () => {
  const internal = [
    "discard_recovery",
    "select_attack_resource",
    "attach_hand_energy",
    "capture_search",
    "pause",
  ];
  expect(internal.every((k) => EFFECT_NODE_KINDS.some((actual) => actual === k))).toBe(true);
  expect([...packageEffectKinds].sort()).toEqual(
    EFFECT_NODE_KINDS.filter((k) => !internal.includes(k)).sort(),
  );
  for (const kind of internal) expect(effectNode.safeParse({ kind }).success).toBe(false);
});

test("authored rule vocabularies accept the engine tuples without independent schema lists", () => {
  const slot = { id: "ability", name: "Ability" };
  for (const rule of ABILITY_RULES)
    expect(definition.safeParse({ ...host, abilities: [{ ...slot, rule }] }).success).toBe(true);
  for (const mechanic of ABILITY_MECHANICS)
    expect(definition.safeParse({ ...host, abilities: [{ ...slot, mechanic }] }).success).toBe(
      true,
    );
  expect(definition.safeParse({ ...host, ruleTags: [...RULE_TAGS] }).success).toBe(true);
  const stadium = {
    category: "trainer",
    name: "Stadium",
    gameplayId: "field",
    definitionId: "field.v1",
    subtype: "stadium",
    requires: "none",
    effect: [],
  };
  for (const stadiumRule of STADIUM_RULES)
    expect(definition.safeParse({ ...stadium, stadiumRule }).success).toBe(true);
  for (const requires of TRAINER_REQUIREMENTS)
    expect(definition.safeParse({ ...stadium, requires }).success).toBe(true);
  for (const kind of CONDITION_KINDS)
    expect(effectNode.safeParse({ kind: "condition", side: "self", spec: { kind } }).success).toBe(
      true,
    );
  const raw = {
    kind: "damage_out",
    value: 10,
    scope: "seat",
    duration: "while_in_play",
    filter: { opponentActiveOnly: true },
  };
  const valid = (modifier: typeof raw) =>
    effectNode.safeParse({ kind: "modifier", side: "self", modifier }).success;
  for (const kind of MODIFIER_KINDS)
    expect(
      valid({
        ...raw,
        kind,
        duration: kind === "attack_damage_prize" ? "until_match_end" : raw.duration,
      }),
    ).toBe(kind !== "delayed_knockout");
  for (const scope of MODIFIER_SCOPES) expect(valid({ ...raw, scope })).toBe(true);
  for (const duration of MODIFIER_DURATIONS) expect(valid({ ...raw, duration })).toBe(true);
});

test("all predicate leaves and combinators round-trip", () => {
  const cases = {
    category: { kind: "category", value: "energy" },
    subtype: { kind: "subtype", value: "pokemon_tool" },
    basic,
    stage: { kind: "stage", value: "stage1" },
    attribute: { kind: "attribute", value: 5 },
    hasRuleBox: { kind: "hasRuleBox", value: false },
    hasDamageCounters: { kind: "hasDamageCounters", value: true },
    hasTrait: { kind: "hasTrait", value: "GX" },
    excludeTrait: { kind: "excludeTrait", value: "GX" },
    name: { kind: "name", value: "Host" },
    namePrefix: { kind: "namePrefix", value: "Ho" },
    hasAttackName: { kind: "hasAttackName", value: "Hit" },
    all: { kind: "all", predicates: [basic] },
    any: { kind: "any", predicates: [basic] },
    not: { kind: "not", predicate: basic },
  } satisfies Cases<CardPredicate>;
  for (const item of Object.values(cases)) expect(cardPredicate.parse(item)).toEqual(item);
});

test("all numeric expressions and conditions round-trip without lost fields", () => {
  const conditions = {
    opponent_active_matches: { kind: "opponent_active_matches", predicate: basic },
    own_stadium: { kind: "own_stadium" },
    moved_to_active_this_turn: { kind: "moved_to_active_this_turn" },
    lost_on_last_opponent_turn: {
      kind: "lost_on_last_opponent_turn",
      byAttackDamage: true,
      predicate: basic,
    },
    board_matches: { kind: "board_matches", side: "self", zone: "bench", predicate: basic, min: 1 },
    gte: { kind: "gte", expr: one, min: 1 },
  } satisfies Cases<ValueCondition>;
  const cases = {
    const: one,
    add: { kind: "add", terms: [one] },
    mul: { kind: "mul", factor: -2, expr: one },
    if: { kind: "if", cond: conditions.own_stadium, then: one, else: one },
    attached_energy_units: { kind: "attached_energy_units", scope: "both_active", attribute: 1 },
    attached_energy_cards: { kind: "attached_energy_cards", scope: "own_board", name: "Basic" },
    damage_counters: { kind: "damage_counters", scope: "self" },
    bench_count: { kind: "bench_count", scope: "both" },
    taken_prizes: { kind: "taken_prizes", scope: "opponent" },
    hand_cards: { kind: "hand_cards", scope: "opponent", predicate: basic },
    effective_retreat: { kind: "effective_retreat", scope: "opponent_active" },
    surplus_energy: { kind: "surplus_energy" },
    zone_cards: { kind: "zone_cards", side: "self", zone: "discard", predicate: basic },
    board_count: { kind: "board_count", side: "opponent", zone: "board", predicate: basic },
  } satisfies Cases<ValueExpr>;
  for (const item of [
    ...Object.values(cases),
    ...Object.values(conditions).map((cond) => ({ ...cases.if, cond })),
  ])
    expect(valueExpr.parse(item)).toEqual(item);
});

test("all static modifiers round-trip with predicates and optional fields", () => {
  const cases = {
    damage_out: {
      kind: "damage_out",
      scope: "own_board",
      amount: 20,
      attacker: basic,
      opponentActiveOnly: true,
    },
    damage_in: { kind: "damage_in", scope: "self", delta: -10, defender: basic, nonStacking: true },
    max_hp: { kind: "max_hp", scope: "both_boards", delta: -30, target: basic },
    retreat_delta: { kind: "retreat_delta", scope: "self", delta: 1, activeOnly: true },
    retreat_free: { kind: "retreat_free", scope: "self" },
    waive_attack_cost: {
      kind: "waive_attack_cost",
      scope: "self",
      minLostZone: 4,
      attackId: "hit",
    },
    reduce_colorless_cost: {
      kind: "reduce_colorless_cost",
      scope: "self",
      by: "opponent_board_matching",
      match: basic,
    },
    remove_weakness: {
      kind: "remove_weakness",
      scope: "both_boards",
      blockedByAbilityProtection: true,
    },
    override_weakness: {
      kind: "override_weakness",
      scope: "opponent_board",
      attribute: 2,
      factor: 2,
    },
    bench_limit: {
      kind: "bench_limit",
      scope: "own_board",
      limit: 8,
      requiresOwnBoardMatch: basic,
    },
    tool_limit: { kind: "tool_limit", scope: "self", limit: 3 },
    immune_conditions: { kind: "immune_conditions", scope: "self", conditions: ["paralysis"] },
  } satisfies Cases<StaticModifierSpec>;
  for (const item of Object.values(cases)) expect(staticModifier.parse(item)).toEqual(item);
});

test("rejects unknown fields, unsafe numbers, and excessively deep or wide rule trees", () => {
  let p: CardPredicate = basic,
    e: ValueExpr = one;
  for (let i = 1; i < 8; i++) {
    p = { kind: "not", predicate: p };
    e = { kind: "mul", factor: 1, expr: e };
  }
  expect(cardPredicate.safeParse(p).success).toBe(true);
  expect(valueExpr.safeParse(e).success).toBe(true);
  expect(cardPredicate.safeParse({ kind: "not", predicate: p }).success).toBe(false);
  expect(valueExpr.safeParse({ kind: "mul", factor: 1, expr: e }).success).toBe(false);
  expect(cardPredicate.safeParse({ kind: "all", predicates: Array(17).fill(basic) }).success).toBe(
    false,
  );
  expect(valueExpr.safeParse({ kind: "add", terms: [{ ...one, extra: 1 }] }).success).toBe(false);
  expect(valueExpr.safeParse({ ...one, value: Number.MAX_SAFE_INTEGER + 1 }).success).toBe(false);
  expect(cardPredicate.safeParse({ ...basic, extra: true }).success).toBe(false);
  expect(
    staticModifier.safeParse({ kind: "max_hp", scope: "self", delta: 1, extra: true }).success,
  ).toBe(false);
  expect(staticModifier.safeParse({ kind: "max_hp", scope: "self", delta: 1.5 }).success).toBe(
    false,
  );
  let tree: unknown = { kind: "force_tails" };
  for (let i = 0; i < 40; i++) tree = { kind: "sequence", nodes: [tree] };
  expect(effectNode.safeParse(tree).success).toBe(false);
});

test("behavior params allow bounded primitive data only, and each step consumes work", () => {
  const node = { kind: "behavior" as const, id: "custom" };
  const good = { ...node, params: { factor: 0.5, enabled: true, label: "ok" } };
  expect(effectNode.parse(good)).toEqual(good);
  for (const params of [
    { nested: {} },
    { bad: NaN },
    { bad: Infinity },
    { bad: () => 42 },
    { bad: "x".repeat(161) },
    JSON.parse('{"__proto__":1}'),
    { constructor: "bad" },
    { prototype: "bad" },
    Object.fromEntries(Array.from({ length: 17 }, (_, i) => ["p" + i, 1])),
  ])
    expect(effectNode.safeParse({ ...node, params }).success).toBe(false);
  expect(effectNode.safeParse({ ...node, extra: true }).success).toBe(false);
  expect(effectNode.safeParse({ ...node, id: "" }).success).toBe(false);
  expect(() => checkEffectWork(Array(4096).fill(node))).not.toThrow();
  expect(() => checkEffectWork(Array(4097).fill(node))).toThrow("EFFECT_LIMIT");
});

const mod = { kind: "max_hp", scope: "self", delta: 20 };
const behavior = "schema-custom";
const host = {
  category: "pokemon",
  name: "Host",
  gameplayId: "host",
  definitionId: "host.v1",
  basic: true,
  hp: 100,
  attribute: 1,
  retreat: 1,
  weakness: null,
  resistance: null,
  attacks: [
    {
      id: "hit",
      name: "Hit",
      cost: [],
      damage: 30,
      damageExpr: {
        kind: "add",
        terms: [
          { kind: "const", value: 7 },
          { kind: "mul", factor: 2, expr: { kind: "const", value: 4 } },
        ],
      },
      a5Effect: [{ kind: "behavior", id: behavior, params: { cards: 1 } }],
    },
  ],
  abilities: [
    { id: "plugin", name: "Plugin", behavior },
    { id: "health", name: "Health", staticModifiers: [mod] },
  ],
};
test("activation cannot be combined with an ability behavior or static modifiers", () => {
  const activation = { trigger: "manual", effect: [{ kind: "force_tails" }] };
  for (const slot of host.abilities) {
    expect(definition.safeParse({ ...host, abilities: [slot] }).success).toBe(true);
    expect(
      definition.safeParse({ ...host, abilities: [{ ...slot, quota: "entity", activation }] })
        .success,
    ).toBe(false);
  }
  expect(definition.safeParse({ ...host, staticModifiers: [mod] }).success).toBe(true);
});

function profile() {
  const cards = [
    host,
    {
      ...host,
      name: "Target",
      gameplayId: "target",
      definitionId: "target.v1",
      weakness: { attribute: 1, factor: 2 },
      abilities: [],
    },
    {
      category: "energy",
      name: "Energy",
      gameplayId: "energy",
      definitionId: "energy.v1",
      basic: true,
      provides: [1],
    },
  ];
  const source = {
    version: "schema-integration",
    prints: cards.map((c, i) => ({ printId: i + 1, gameplayId: c.gameplayId })),
    revisions: cards.map((definition) => ({ definition })),
    formats: [
      {
        id: "standard",
        name: "Standard",
        firstTurn: { attack: true, supporter: false },
        playablePrintIds: [1, 2, 3],
        effectiveDefinitions: cards.map(({ gameplayId, definitionId }) => ({
          gameplayId,
          definitionId,
        })),
        unresolvedCombinations: [],
      },
    ],
    presets: [],
  };
  const sha = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");
  return readPackage(buildPackage(source, sha), sha).profiles.standard!;
}
function decide(set: CardBehaviorSet, s: MatchState, seat: SeatId, decision: Decision) {
  const r = advanceMatch(
    s,
    {
      commandId: "d" + s.commitVersion,
      actorSeat: seat,
      expectedPromptGeneration: s.observerPromptSeq[seat],
      payload: { type: "decision", decision },
    },
    set,
  );
  expect(r.status).toBe("candidate");
  return r.state;
}
test("build/read accepts unregistered IDs; the loaded cards execute the expression, modifier and behavior", () => {
  const f = profile(); // Static compilation must not consult the process-local behavior registry.
  expect(f.catalog[1]!.attacksSummary[0]!.damage).toBe(30);
  const seen: unknown[] = [];
  let abilityQueries = 0;
  const set = createBehaviorSet([
    {
      id: behavior,
      extraAttacks() {
        abilityQueries++;
        return [];
      },
      effectExecute({ m, seat, result }, params) {
        seen.push(params?.cards);
        m.draw(seat, "effect", Number(params?.cards));
        m.complete(result(1));
      },
    },
  ]);
  const order = Array.from({ length: 60 }, (_, i) => i);
  const deck = (head: number) => [head, ...Array<number>(59).fill(3)];
  let s = createMatch(
    {
      matchId: "schema",
      content: f.content,
      rules: { ...f.rules, granular: false },
      decks: { A: deck(1), B: deck(2) },
      random: { version: "scripted-tape-v1", tape: [true, order, order] },
    },
    set,
  ).state;
  s = decide(set, s, "A", { kind: "order", choice: "first" });
  for (const seat of ["A", "B"] as const)
    s = decide(set, s, seat, { kind: "placement", active: handRefs(s, seat)[0]!, bench: [] });
  expect(queryEffectiveMaxHP(s, s.players.A.active!)).toBe(120);
  const r = advanceMatch(
    s,
    {
      commandId: "attack",
      actorSeat: "A",
      expectedCommitVersion: s.commitVersion,
      payload: { type: "action", action: { kind: "attack", attack: "hit" } },
    },
    set,
  );
  expect(r.status).toBe("candidate");
  expect(r.state.events.find((e) => e.type === "damage")).toMatchObject({
    trace: { D1: 45, D6: 90 },
  });
  expect(seen).toEqual([1]);
  expect(abilityQueries).toBeGreaterThan(0);
});
