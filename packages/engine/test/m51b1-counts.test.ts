import { DEFAULT_RULE_SCRIPTS } from "../../rules/src/behaviors/index.js";
import { attachmentOps, boardOps, combatOps, flowOps } from "../src/effects/operations.js";
import { expect, test } from "vitest";
import {
  attackBaseDamage,
  evaluateValueExpr,
  needsOpponentHandInspection,
  pokemon,
  queryStaticConditionImmunity,
  type AbilitySlotId,
  type AttackSlotDefinition,
  type CardDefinition,
  type CardDefinitionId,
  type GameplayCardId,
  type MatchConfig,
  type SeatId,
  type ValueExpr,
} from "../src/index.js";
import { initial, fixtureTx } from "./mutation-fixture.js";
import { getEffectHandler } from "../src/effects/handlers/registry.js";
import type { EffectNode } from "../src/index.js";

const identity = (name: string) => ({
  name,
  definitionId: name as CardDefinitionId,
  gameplayId: name as GameplayCardId,
});
const move: AttackSlotDefinition = { id: "hit", name: "Hit", cost: [], damage: 0 };
const creature = {
  ...identity("Pilot"),
  category: "pokemon",
  basic: true,
  hp: 200,
  attribute: 4,
  weakness: null,
  resistance: null,
  retreat: 0,
  attacks: [move],
  abilities: [],
  ruleTags: ["fusion_strike"],
} satisfies CardDefinition;
const trainer = {
  ...identity("Named"),
  category: "trainer",
  subtype: "supporter",
  requires: "none",
  effect: [],
} satisfies CardDefinition;
const basic = {
  ...identity("Basic"),
  category: "energy",
  basic: true,
  provides: [4],
} satisfies CardDefinition;
const special = {
  ...identity("Multi"),
  category: "energy",
  basic: false,
  energyProfile: { units: [[4, 5], [4]] },
} satisfies CardDefinition;
function fixture() {
  const defs: CardDefinition[] = [
    creature,
    { ...creature, ...identity("Other"), ruleTags: [], attribute: 5 },
    trainer,
    { ...trainer, ...identity("OtherTrainer") },
    basic,
    special,
    { ...trainer, ...identity("Suppression"), subtype: "stadium", stadiumRule: "suppress_energy" },
  ];
  const config: MatchConfig = {
    matchId: "counts",
    rules: { version: "test", deckSize: 60, benchSize: 5, prizeCount: 6, copyLimit: 4 },
    content: {
      version: "counts",
      prints: Object.fromEntries(
        defs.map((d, i) => [
          "cn:" + (i + 1),
          { printId: "cn:" + (i + 1), gameplayId: d.gameplayId },
        ]),
      ),
      definitions: Object.fromEntries(defs.map((d) => [d.gameplayId, structuredClone(d)])),
    },
    decks: {
      A: ["cn:1", "cn:1", "cn:2", "cn:3", "cn:3", "cn:4", "cn:3", "cn:7"],
      B: ["cn:2", "cn:1", "cn:1", "cn:5", "cn:6", "cn:3", "cn:3"],
    },
    random: { version: "xoshiro128ss-v1", seed: [1, 2, 3, 4] },
  };
  const s = { ...initial(config), behaviors: DEFAULT_RULE_SCRIPTS },
    tx = fixtureTx(s);
  const take = (seat: SeatId) => s.players[seat].deck.shift()!;
  for (const seat of ["A", "B"] as const) {
    boardOps.placeOnBench(tx, seat, take(seat));
    s.players[seat].active = s.players[seat].bench.shift()!;
    boardOps.placeOnBench(tx, seat, take(seat));
    boardOps.placeOnBench(tx, seat, take(seat));
  }
  const own = s.players.A,
    rival = s.players.B;
  own.discard.push(take("A"), take("A"), take("A"));
  own.hand.push(take("A"));
  rival.hand.push(rival.deck.pop()!);
  rival.lostZone.push(rival.deck.pop()!);
  attachmentOps.bind(tx, take("B"), rival.active!, "deck");
  attachmentOps.bind(tx, take("B"), rival.bench[0]!, "deck");
  own.active!.damageCounters = 1;
  rival.bench[1]!.damageCounters = 2;
  const ctx = { user: own.active!, declared: move, seat: "A" as const };
  return { s, tx, ctx, own, rival, take };
}

test("counts physical cards in requested zones without inspecting hidden hands or mutating state", () => {
  const { s, ctx, rival } = fixture();
  const query = {
    kind: "zone_cards",
    side: "self",
    zone: "discard",
    predicate: { kind: "name", value: "Named" },
  } satisfies ValueExpr;
  const before = JSON.stringify(s);
  const read = (expr: ValueExpr) => evaluateValueExpr(s, ctx, expr);
  expect(read(query)).toBe(2);
  expect(read({ ...query, predicate: { kind: "category", value: "trainer" } })).toBe(3);
  expect(read({ ...query, zone: "hand" })).toBe(1);
  expect(read({ ...query, side: "opponent" })).toBe(0);
  expect(read({ ...query, zone: "lost_zone", side: "opponent" })).toBe(1);
  expect(read({ ...query, zone: "deck" })).toBe(0);
  expect(evaluateValueExpr(s, { ...ctx, seat: "B", user: rival.active! }, query)).toBe(0);
  expect(
    needsOpponentHandInspection({
      ...move,
      damageExpr: { ...query, side: "opponent", zone: "hand" },
    }),
  ).toBe(false);
  expect(JSON.stringify(s)).toBe(before);
});

test("counts each live entity once, evaluating composition and damage in its requested field zone", () => {
  const { s, ctx, own, rival } = fixture();
  const read = (expr: ValueExpr) => evaluateValueExpr(s, ctx, expr);
  const query = {
    kind: "board_count",
    side: "self",
    zone: "board",
    predicate: { kind: "hasTrait", value: "fusion_strike" },
  } satisfies ValueExpr;
  expect(read(query)).toBe(2);
  expect(read({ ...query, zone: "bench" })).toBe(1);
  expect(read({ ...query, zone: "active" })).toBe(1);
  expect(read({ ...query, side: "opponent" })).toBe(2);
  const nested = {
    ...query,
    side: "opponent",
    zone: "bench",
    predicate: {
      kind: "all",
      predicates: [
        { kind: "attribute", value: 4 },
        { kind: "not", predicate: { kind: "hasDamageCounters", value: false } },
      ],
    },
  } satisfies ValueExpr;
  expect(read(nested)).toBe(1);
  rival.bench[1]!.damageCounters = 0;
  expect(read(nested)).toBe(0);
  own.active = null;
  expect(read({ ...query, zone: "active" })).toBe(0);
  expect(read(query)).toBe(1);
});

test("a board_matches condition branches identically in value expressions and effect handlers, on either side", () => {
  const { s, tx, ctx, own, rival } = fixture();
  const condition = {
    kind: "board_matches",
    side: "opponent",
    zone: "bench",
    predicate: { kind: "hasDamageCounters", value: true },
  } as const;
  const node = {
    kind: "conditional",
    condition,
    then: [{ kind: "shuffle_deck" }],
    otherwise: [{ kind: "heal", target: "active", amount: "all" }],
  } satisfies EffectNode;
  flowOps.pushFrame(tx, [node], [], "M");
  let chosen: EffectNode[] = [];
  const check = (seat: SeatId, matches: boolean) => {
    const expr = {
      kind: "if",
      cond: condition,
      then: { kind: "const", value: 1 },
    } satisfies ValueExpr;
    expect(evaluateValueExpr(s, { ...ctx, seat }, expr)).toBe(Number(matches));
    getEffectHandler("conditional").execute(
      {
        tx,
        s,
        seat,
        frame: s.stack.at(-1)!,
        prompt: null,
        answer: undefined,
        result: () => {
          throw Error("branch must not emit direct result");
        },
        child: (nodes) => {
          chosen = nodes;
        },
      },
      node,
    );
    expect(chosen).toEqual(matches ? node.then : node.otherwise);
  };
  check("A", true);
  check("B", false);
  own.bench[0]!.damageCounters = 1;
  check("B", true);
  rival.bench[1]!.damageCounters = 0;
  check("A", false);
});

test("counts opponents' effective Energy units across active and bench, not attachments or attributes", () => {
  const { s, ctx, take } = fixture();
  const query = { kind: "attached_energy_units", scope: "opponent_board" } satisfies ValueExpr;
  expect(evaluateValueExpr(s, ctx, query)).toBe(3);
  expect(evaluateValueExpr(s, ctx, { ...query, attribute: 4 })).toBe(3);
  expect(evaluateValueExpr(s, ctx, { ...query, attribute: 5 })).toBe(1);
  const printed = {
    ...move,
    damageExpr: { kind: "mul", factor: 50, expr: query },
  } satisfies AttackSlotDefinition;
  expect(attackBaseDamage(s, ctx.user, printed, printed)).toBe(150);
  s.stadium = { owner: "A", card: take("A"), enteredAtCommit: 0 };
  expect(evaluateValueExpr(s, ctx, query)).toBe(2);
  expect(evaluateValueExpr(s, ctx, { ...query, attribute: 4 })).toBe(1);
  expect(evaluateValueExpr(s, ctx, { ...query, attribute: 11 })).toBe(1);
});

test("immune_conditions prevents only the specified kinds and respects effective ability suppression", () => {
  const { s, tx, own, rival } = fixture();
  s.current = "B";
  pokemon(s, own.active!).abilities = [
    {
      id: "immunity" as AbilitySlotId,
      name: "Immunity",
      staticModifiers: [{ kind: "immune_conditions", scope: "self", conditions: ["paralysis"] }],
    },
  ];
  expect(queryStaticConditionImmunity(s, own.active!, "paralysis")).toBe(true);
  combatOps.condition(tx, "A", { kind: "paralysis" });
  expect(own.active!.conditions.exclusive).toBeNull();
  combatOps.condition(tx, "A", { kind: "sleep" });
  expect(own.active!.conditions.exclusive?.kind).toBe("sleep");
  combatOps.condition(tx, "A", { kind: "poison" });
  expect(own.active!.conditions.poison).not.toBeNull();
  pokemon(s, rival.active!).abilities = [
    { id: "gas" as AbilitySlotId, name: "Suppression", script: "gas" },
  ];
  expect(queryStaticConditionImmunity(s, own.active!, "paralysis")).toBe(false);
  combatOps.condition(tx, "A", { kind: "paralysis" });
  expect(own.active!.conditions.exclusive?.kind).toBe("paralysis");
});
