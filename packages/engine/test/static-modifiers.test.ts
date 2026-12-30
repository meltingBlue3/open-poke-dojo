import { DEFAULT_RULE_SCRIPTS } from "../../rules/src/behaviors/index.js";
import { withRuleOps } from "../src/behaviors/mutation.js";
import { attachmentOps, boardOps, combatOps, flowOps } from "../src/effects/operations.js";
import { expect, it } from "vitest";
import {
  clone,
  collectScriptMainActions,
  legalActions,
  pokemon,
  queryAttackDamageModifiers,
  queryEffectiveAttackCost,
  queryEffectiveBenchLimit,
  queryEffectiveMaxHP,
  queryEffectiveRetreat,
  queryEffectiveToolLimit,
  queryEffectiveWeakness,
  queryStaticDamageOut,
  queryStaticDamageIn,
  queryStaticMaxHPDelta,
  queryStaticAttackCost,
  queryStaticBenchLimits,
  queryStaticRetreat,
  queryStaticToolLimits,
  queryStaticWeakness,
  remainingHP,
  validActivation,
  type AbilitySlotDefinition,
  type AttackSlotDefinition,
  type CardDefinition,
  type CardDefinitionId,
  type GameplayCardId,
  type MatchConfig,
  type SeatId,
  type StaticModifierSpec,
  type CardPredicate,
} from "../src/index.js";
import { damageTargets, executingAttack } from "../src/modifiers/rules.js";
import { matchesEnergyHost } from "../src/domain/predicate.js";
import { initial, fixtureTx } from "./mutation-fixture.js";

const identity = (name: string) => ({
  name,
  gameplayId: name as GameplayCardId,
  definitionId: name as CardDefinitionId,
});
const slot = (id: string, fields: Partial<AbilitySlotDefinition>): AbilitySlotDefinition => ({
  id: id as AbilitySlotDefinition["id"],
  name: id,
  ...fields,
});
const move: AttackSlotDefinition = {
  id: "hit",
  name: "Hit",
  cost: [5, 11, 11, 11, 11],
  damage: 50,
};
const creature = {
  ...identity("A"),
  category: "pokemon",
  basic: true,
  hp: 100,
  attribute: 5,
  retreat: 3,
  weakness: { attribute: 1, factor: 2 },
  resistance: null,
  attacks: [move],
  abilities: [],
} satisfies CardDefinition;
const tool = {
  ...identity("Tool"),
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
const basic = {
  ...identity("Basic energy"),
  category: "energy",
  basic: true,
  provides: [5],
} satisfies CardDefinition;
const special = {
  ...identity("Special energy"),
  category: "energy",
  basic: false,
  energyProfile: { units: [[11]], protectAbilities: true },
} satisfies CardDefinition;
const trait = (value: "V" | "ex" | "tera"): CardPredicate => ({ kind: "hasTrait", value });

function fixture() {
  const defs: CardDefinition[] = [
    creature,
    { ...creature, ...identity("A bench") },
    { ...creature, ...identity("B"), attribute: 4, ruleTags: ["V", "ex"] },
    { ...creature, ...identity("B bench"), attribute: 4, ruleTags: ["VSTAR", "ex"] },
    tool,
    stadium,
    basic,
    special,
  ];
  const config: MatchConfig = {
    matchId: "static",
    rules: {
      version: "test",
      deckSize: 60,
      copyLimit: 4,
      benchSize: 5,
      prizeCount: 6,
      firstTurn: { attack: true, supporter: false },
    },
    content: {
      version: "test",
      prints: Object.fromEntries(
        defs.map((d, i) => [
          "cn:" + (i + 1),
          { printId: "cn:" + (i + 1), gameplayId: d.gameplayId },
        ]),
      ),
      definitions: Object.fromEntries(defs.map((d) => [d.gameplayId, d])),
    },
    decks: {
      A: [
        "cn:1",
        "cn:2",
        "cn:5",
        "cn:6",
        "cn:7",
        "cn:8",
        "cn:7",
        "cn:7",
        "cn:7",
        "cn:7",
        "cn:7",
        "cn:7",
      ],
      B: [
        "cn:3",
        "cn:4",
        "cn:5",
        "cn:6",
        "cn:7",
        "cn:8",
        "cn:7",
        "cn:7",
        "cn:7",
        "cn:7",
        "cn:7",
        "cn:7",
      ],
    },
    random: { version: "xoshiro128ss-v1", seed: [1, 2, 3, 4] },
  };
  const s = { ...initial(config), behaviors: DEFAULT_RULE_SCRIPTS },
    tx = fixtureTx(s);
  for (const seat of ["A", "B"] as const) {
    const p = s.players[seat];
    boardOps.placeOnBench(tx, seat, p.deck.shift()!);
    p.active = p.bench.shift()!;
    boardOps.placeOnBench(tx, seat, p.deck.shift()!);
  }
  s.window = "M";
  s.turn = 2;
  s.first = "B";
  s.current = "A";
  s.next = { type: "action", seat: "A" };
  const a = s.players.A.active!,
    b = s.players.B.active!,
    ab = s.players.A.bench[0]!,
    bb = s.players.B.bench[0]!;
  const take = (seat: SeatId, print: string) => {
    const p = s.players[seat],
      i = p.deck.findIndex((id) => s.instances[id]!.printId === print);
    if (i < 0) throw Error("fixture card missing");
    return p.deck.splice(i, 1)[0]!;
  };
  const setStadium = (fields: Partial<CardDefinition>) => {
    Object.assign(s.config.content.definitions.Stadium!, fields);
    if (!s.stadium) s.stadium = { card: take("A", "cn:6"), owner: "A", enteredAtCommit: 0 };
  };
  const bindTool = (fields: Partial<CardDefinition> = {}) => {
    Object.assign(s.config.content.definitions.Tool!, fields);
    attachmentOps.bind(tx, take("A", "cn:5"), a, "deck");
  };
  const bindEnergy = (fields: Partial<CardDefinition> = {}) => {
    Object.assign(s.config.content.definitions["Special energy"]!, fields);
    attachmentOps.bind(tx, take("A", "cn:8"), a, "deck");
  };
  const A = pokemon(s, a),
    AB = pokemon(s, ab),
    B = pokemon(s, b),
    BB = pokemon(s, bb);
  return { s, tx, a, b, ab, bb, A, AB, B, BB, take, setStadium, bindTool, bindEnergy };
}
const v = (): CardPredicate => ({
  kind: "any",
  predicates: (["V", "VSTAR", "VMAX", "V-UNION"] as const).map((value) => ({
    kind: "hasTrait",
    value,
  })),
});
it("evaluates static damage auras, self reduction, non-stacking team reduction and Tool bonuses", () => {
  const { s, a, b, bb, A, AB, B, BB, bindTool, setStadium } = fixture();
  const aura = slot("boost", {
    staticModifiers: [
      {
        kind: "damage_out",
        scope: "own_board",
        amount: 20,
        attacker: { kind: "attribute", value: 5 },
        opponentActiveOnly: true,
      },
    ],
  });
  A.abilities.push(aura);
  AB.abilities.push(aura);
  const reduction = slot("guard", {
    staticModifiers: [
      {
        kind: "damage_in",
        scope: "own_board",
        delta: -10,
        defender: trait("ex"),
        opponentAttackOnly: true,
        nonStacking: true,
      },
    ],
  });
  B.abilities.push(
    reduction,
    slot("self", {
      staticModifiers: [
        { kind: "damage_in", scope: "self", delta: -30, opponentAttackOnly: false },
      ],
    }),
  );
  BB.abilities.push(reduction);
  bindTool({
    staticModifiers: [
      { kind: "damage_out", scope: "self", amount: 30, defender: v(), opponentActiveOnly: true },
      {
        kind: "damage_out",
        scope: "self",
        amount: 20,
        defender: { kind: "any", predicates: [trait("V"), trait("ex")] },
        opponentActiveOnly: true,
      },
    ],
    hpBonus: 20,
    damageOut: 10,
  });
  expect(queryStaticDamageOut(s, a, b)).toBe(90);
  expect(queryAttackDamageModifiers(s, a, b)).toEqual({ attacker: 100, defender: -40 });
  expect(queryAttackDamageModifiers(s, a, bb)).toEqual({ attacker: 10, defender: -10 });
  expect(queryAttackDamageModifiers(s, b, b)).toEqual({ attacker: 0, defender: -30 });
  expect(queryEffectiveMaxHP(s, a)).toBe(120);
  const frozen = clone(s.modifiers);
  setStadium({ stadiumRule: "suppress_tools" });
  expect(queryAttackDamageModifiers(s, a, b)).toEqual({ attacker: 40, defender: -40 });
  expect(queryEffectiveMaxHP(s, a)).toBe(100);
  expect(s.modifiers).toEqual(frozen);
});
it("evaluates free retreat, Tool retreat reduction, waiver, non-stacking cost discounts, and attack-specific reductions", () => {
  const { s, a, A, AB, B, bindTool, take } = fixture();
  AB.abilities.push(
    slot("retreat", {
      staticModifiers: [
        { kind: "retreat_free", scope: "own_board", target: { kind: "basic", value: true } },
      ],
    }),
  );
  bindTool({ staticModifiers: [{ kind: "retreat_delta", scope: "self", delta: -2 }] });
  expect(queryStaticRetreat(s, a)).toEqual({ free: true, delta: -2 });
  expect(queryEffectiveRetreat(s, a)).toBe(0);
  A.basic = false;
  A.stage = "stage2";
  expect(queryEffectiveRetreat(s, a)).toBe(1);
  const discounts: StaticModifierSpec[] = [
    {
      kind: "reduce_colorless_cost",
      scope: "self",
      attackId: move.id,
      by: "opponent_taken_prizes",
      nonStacking: true,
    },
    {
      kind: "reduce_colorless_cost",
      scope: "self",
      by: "opponent_board_matching",
      match: v(),
      nonStacking: true,
    },
  ];
  A.abilities.push(
    slot("discount", { staticModifiers: discounts }),
    slot("duplicate", { staticModifiers: discounts }),
  );
  s.players.B.prizes = Array.from({ length: 6 }, (_, i) => ({
    slot: i,
    card: i < 2 ? null : take("B", "cn:7"),
  }));
  expect(queryStaticAttackCost(s, a, move)).toEqual({ waived: false, colorlessReduction: 4 });
  expect(queryEffectiveAttackCost(s, a, move)).toEqual([5]);
  expect(queryEffectiveAttackCost(s, a, { ...move, id: "other" })).toEqual([5, 11, 11]);
  A.abilities.push(
    slot("lost", {
      staticModifiers: [{ kind: "waive_attack_cost", scope: "self", minLostZone: 2 }],
    }),
  );
  s.players.A.lostZone.push(take("A", "cn:7"));
  expect(queryEffectiveAttackCost(s, a, move)).toEqual([5]);
  B.ruleTags = [];
  expect(queryEffectiveAttackCost(s, a, move)).toEqual([5, 11]);
  s.players.A.lostZone.push(take("A", "cn:7"));
  expect(queryStaticAttackCost(s, a, move).waived).toBe(true);
  expect(queryEffectiveAttackCost(s, a, move)).toEqual([]);
});
it("evaluates both seats' weakness removal before opposing override; respects Ability protection only for abilities", () => {
  const { s, a, A, AB, B, bindEnergy, setStadium } = fixture();
  B.abilities.push(
    slot("override", {
      staticModifiers: [
        {
          kind: "override_weakness",
          scope: "opponent_board",
          target: { kind: "attribute", value: 5 },
          attribute: 3,
          factor: 2,
          blockedByAbilityProtection: true,
        },
      ],
    }),
  );
  expect(queryStaticWeakness(s, a)).toEqual({ matched: true, value: { attribute: 3, factor: 2 } });
  const removeWeakness: StaticModifierSpec = {
    kind: "remove_weakness",
    scope: "both_boards",
    target: { kind: "attribute", value: 5 },
    blockedByAbilityProtection: true,
  };
  B.abilities.push(slot("remove", { staticModifiers: [removeWeakness] }));
  expect(queryEffectiveWeakness(s, a)).toBe(null);
  bindEnergy();
  expect(queryEffectiveWeakness(s, a)).toEqual(A.weakness);
  AB.abilities.push(slot("ally remove", { staticModifiers: [removeWeakness] }));
  expect(queryEffectiveWeakness(s, a)).toBe(null);
  AB.abilities = [];
  B.abilities.pop();
  setStadium({ stadiumRule: "suppress_energy" });
  expect(queryEffectiveWeakness(s, a)).toEqual({ attribute: 3, factor: 2 });
  setStadium({
    stadiumRule: "suppress_tools",
    staticModifiers: [
      { kind: "remove_weakness", scope: "both_boards", blockedByAbilityProtection: true },
    ],
  });
  expect(queryEffectiveWeakness(s, a)).toBe(null);
});
it("evaluates stadium and Tool capacity plus filters both beneficiary boards", () => {
  const { s, a, A, B, setStadium } = fixture();
  A.abilities.push(
    slot("expand", { staticModifiers: [{ kind: "tool_limit", scope: "self", limit: 4 }] }),
  );
  expect(queryStaticToolLimits(s, a)).toEqual([4]);
  expect(queryEffectiveToolLimit(s, a)).toBe(4);
  setStadium({ staticModifiers: [{ kind: "bench_limit", scope: "both_boards", limit: 4 }] });
  expect(queryStaticBenchLimits(s, "B")).toEqual([4]);
  expect(queryEffectiveBenchLimit(s, "A")).toBe(4);
  setStadium({
    staticModifiers: [
      {
        kind: "bench_limit",
        scope: "both_boards",
        limit: 8,
        requiresOwnBoardMatch: trait("tera"),
      },
    ],
  });
  B.ruleTags = ["tera"];
  expect(queryEffectiveBenchLimit(s, "A")).toBe(5);
  expect(queryEffectiveBenchLimit(s, "B")).toBe(8);
});
it("new query-time negative max_hp affects the same HP query and embrace's strict lethal boundary", () => {
  const { s, a, A, AB, take, setStadium } = fixture();
  A.basic = false;
  A.stage = "stage2";
  A.abilities.push(slot("embrace", { script: "embrace" }));
  s.players.A.discard.push(take("A", "cn:7"));
  a.damageCounters = 5;
  expect(remainingHP(s, a)).toBe(50);
  expect(
    collectScriptMainActions(s, "A").some((x) => x.kind === "card_action" && x.targets?.[0] === 0),
  ).toBe(true);
  const maxHP: StaticModifierSpec = {
    kind: "max_hp",
    scope: "both_boards",
    delta: -30,
    target: { kind: "stage", value: "stage2" },
  };
  setStadium({ staticModifiers: [maxHP] });
  expect(queryStaticMaxHPDelta(s, a)).toBe(-30);
  expect(queryEffectiveMaxHP(s, a)).toBe(70);
  expect(remainingHP(s, a)).toBe(20);
  expect(legalActions(s, "A").some((x) => x.kind === "card_action" && x.targets?.[0] === 0)).toBe(
    false,
  );
  setStadium({ staticModifiers: [] });
  AB.abilities.push(slot("gravity", { staticModifiers: [maxHP] }));
  expect(remainingHP(s, a)).toBe(20);
  expect(
    collectScriptMainActions(s, "A").some((x) => x.kind === "card_action" && x.targets?.[0] === 0),
  ).toBe(false);
  expect(s.modifiers).toEqual([]);
});
it("authored predicates, non-stacking, suppression and multiple static modifiers compose without persisting modifiers", () => {
  const { s, a, b, A, AB, B, bindTool, bindEnergy, setStadium } = fixture();
  const boost: StaticModifierSpec = {
    kind: "damage_out",
    scope: "own_board",
    amount: 30,
    defender: { kind: "all", predicates: [{ kind: "attribute", value: 4 }, trait("ex")] },
    nonStacking: true,
  };
  const aura: StaticModifierSpec = {
    kind: "damage_out",
    scope: "own_board",
    amount: 10,
    attacker: { kind: "attribute", value: 5 },
    opponentActiveOnly: true,
  };
  const ability = slot("boost", { staticModifiers: [boost] });
  const auraSlot = slot("aura", { staticModifiers: [aura] });
  A.abilities.push(ability, auraSlot);
  AB.abilities.push(ability, auraSlot);
  B.abilities.push(
    slot("defense", {
      staticModifiers: [
        {
          kind: "damage_in",
          scope: "self",
          delta: -20,
          attacker: trait("ex"),
          opponentAttackOnly: true,
        },
      ],
    }),
  );
  A.ruleTags = ["ex"];
  bindTool({ staticModifiers: [{ kind: "damage_out", scope: "self", amount: 10 }] });
  bindEnergy({ staticModifiers: [{ kind: "max_hp", scope: "self", delta: 20 }] });
  const modifiers = clone(s.modifiers);
  expect(queryStaticDamageOut(s, a, b)).toBe(60);
  expect(queryStaticDamageIn(s, a, b)).toBe(-20);
  expect(queryEffectiveMaxHP(s, a)).toBe(120);
  setStadium({ stadiumRule: "suppress_tools" });
  expect(queryStaticDamageOut(s, a, b)).toBe(50);
  setStadium({ stadiumRule: "suppress_energy" });
  expect(queryEffectiveMaxHP(s, a)).toBe(100);
  B.abilities.push(slot("gas", { script: "gas" }));
  expect(queryStaticDamageOut(s, a, b)).toBe(10);
  expect(s.modifiers).toEqual(modifiers);
});
it("rechecks a Tool-granted passive when its host or stadium changes", () => {
  const { s, a, A, bindTool, setStadium } = fixture();
  bindTool({
    grant: slot("tool-boost", { staticModifiers: [{ kind: "max_hp", scope: "self", delta: 30 }] }),
  });
  A.ruleTags = ["V"];
  expect(queryEffectiveMaxHP(s, a)).toBe(130);
  setStadium({ stadiumRule: "suppress_tools" });
  expect(queryEffectiveMaxHP(s, a)).toBe(100);
  setStadium({ stadiumRule: "suppress_energy" });
  expect(queryEffectiveMaxHP(s, a)).toBe(130);
  A.ruleTags = ["ex"];
  expect(queryEffectiveMaxHP(s, a)).toBe(100);
});

it("supports new cost, retreat, bench, tool and weakness rules directly as JSON", () => {
  const { s, a, A, AB } = fixture();
  AB.abilities.push(
    slot("support", {
      staticModifiers: [
        {
          kind: "reduce_colorless_cost",
          scope: "own_board",
          by: "const",
          amount: 1,
          target: { kind: "basic", value: true },
        },
        {
          kind: "reduce_colorless_cost",
          scope: "own_board",
          by: "opponent_board_matching",
          amount: 1,
          match: trait("ex"),
        },
        { kind: "retreat_delta", scope: "own_board", delta: 1 },
        { kind: "bench_limit", scope: "own_board", limit: 3 },
        { kind: "tool_limit", scope: "own_board", limit: 2 },
        { kind: "override_weakness", scope: "both_boards", attribute: 5, factor: 3 },
      ],
    }),
  );
  expect(queryEffectiveAttackCost(s, a, move)).toEqual([5, 11]);
  expect(queryEffectiveRetreat(s, a)).toBe(4);
  expect(queryEffectiveBenchLimit(s, "A")).toBe(3);
  expect(queryEffectiveToolLimit(s, a)).toBe(2);
  expect(queryEffectiveWeakness(s, a)).toEqual({ attribute: 5, factor: 3 });
  A.staticModifiers = [{ kind: "waive_attack_cost", scope: "self", attackId: move.id }];
  expect(queryEffectiveAttackCost(s, a, move)).toEqual([]);
  expect(queryEffectiveAttackCost(s, a, { ...move, id: "other" })).toEqual([5, 11]);
});
it("rejects active abilities mixed with behavior or static modifiers", () => {
  const manual = slot("manual", {
    activation: { trigger: "manual", effect: [{ kind: "draw_cards", count: 1 }] },
    quota: "entity",
  });
  expect(validActivation(manual)).toBe(true);
  expect(validActivation({ ...manual, script: "rewrite" })).toBe(false);
  expect(
    validActivation({ ...manual, staticModifiers: [{ kind: "max_hp", scope: "self", delta: 30 }] }),
  ).toBe(false);
  expect(validActivation({ ...manual, staticModifiers: [] })).toBe(true);
});

it("uses the actual reduced declaration for a copied A4 bench hit, filtering and capping recipients", () => {
  const { s, tx, A, B, a, b, take } = fixture();
  const declared: AttackSlotDefinition = {
    id: "copy",
    name: "Copy",
    damage: 0,
    cost: [11, 11],
    copy: { from: "opponent" as const },
  };
  const body: AttackSlotDefinition = {
    id: "snare",
    name: "Snare",
    damage: 10,
    cost: [4, 4, 4],
    targets: { extraEnergy: { cost: [5], damage: 30, targetCount: 2, traits: ["VSTAR"] } },
  };
  A.attacks = [declared];
  B.attacks = [body];
  A.abilities = [
    slot("reduce", {
      staticModifiers: [
        { kind: "reduce_colorless_cost", scope: "self", attackId: "copy", by: "const", amount: 1 },
      ],
    }),
  ];
  combatOps.attack(tx, declared.id, a.layers.at(-1)!.card, false);
  flowOps.copyAttack(tx, b.layers.at(-1)!.card, body.id);
  const exec = executingAttack(s, declared.id);
  expect(exec).toMatchObject({ declared: { id: "copy" }, body: { id: "snare" } });
  const targets = () => damageTargets(s, exec);
  attachmentOps.bind(tx, take("A", "cn:7"), a, "deck");
  expect(targets().count).toBe(0);
  attachmentOps.bind(tx, take("A", "cn:7"), a, "deck");
  expect(targets()).toEqual({ slots: [1], count: 1, damage: 30 });
  const bench = s.players.B.bench;
  bench.push(
    { ...structuredClone(bench[0]!), layers: structuredClone(b.layers) },
    structuredClone(bench[0]!),
  );
  expect(targets()).toEqual({ slots: [1, 3], count: 2, damage: 30 });
});

it("intersects legacy trait and host predicate rather than admitting either constraint alone", () => {
  const { B, BB } = fixture();
  const rule = { hostTrait: "ex", hostPredicate: { kind: "hasTrait", value: "VSTAR" } } as const;
  expect(matchesEnergyHost(B, rule)).toBe(false);
  expect(matchesEnergyHost(BB, rule)).toBe(true);
  expect(matchesEnergyHost({ ...BB, ruleTags: ["VSTAR"] }, rule)).toBe(false);
});

it("admits a deck-attachment trainer only if one on-board form satisfies both host filters", () => {
  const { s, A, AB, take } = fixture();
  const def = s.config.content.definitions.Tool!;
  if (def.category !== "trainer") throw Error("expected trainer");
  def.subtype = "item";
  def.effect = [{ kind: "attach_deck_energy", max: 1, hostTrait: "ex", hostPredicate: trait("V") }];
  s.players.A.hand.push(take("A", "cn:5"));
  const playable = () => legalActions(s, "A").some((action) => action.kind === "trainer");
  A.ruleTags = ["ex"];
  AB.ruleTags = ["V"];
  expect(playable()).toBe(false);
  AB.ruleTags = ["ex", "V"];
  expect(playable()).toBe(true);
});

it("blocks attack effects and records the affected counter amount separately from damage", () => {
  const { s, tx, b, B } = fixture();
  s.window = "A5";
  B.protections = { preventAttackEffects: true };
  expect(combatOps.placeCounters(tx, "B", b, 3)).toBe(0);
  expect(s.events.at(-1)).toEqual({ type: "effectBlocked", seat: "B", target: b.id, count: 3 });
  expect(combatOps.markKnockout(tx, b)).toBe(false);
  combatOps.condition(tx, "B", { kind: "poison" });
  expect(b.conditions.poison).toBeNull();
  expect(b.pendingKnockout).toBeUndefined();
  B.protections = { preventAttackDamage: true };
  expect(combatOps.placeCounters(tx, "B", b, 2)).toBe(2);
  combatOps.condition(tx, "B", { kind: "poison" });
  expect(b.conditions.poison?.counters).toBe(1);
});

it("keeps Ability protection scoped to the source seat, and rule counters bypass it", () => {
  const { s, tx, b, a, take } = fixture();
  attachmentOps.bind(tx, take("B", "cn:8"), b, "deck");
  attachmentOps.bind(tx, take("A", "cn:8"), a, "deck");
  flowOps.pushFrame(tx, [], [a.layers[0]!.card], "M");
  expect(combatOps.placeCounters(tx, "B", b, 2)).toBe(0);
  expect(combatOps.placeCounters(tx, "A", a, 1)).toBe(1);
  expect(boardOps.swap(tx, "B", 0, "active", { source: "ability" })).toBe(false);
  combatOps.countersOn(tx, "B", b, 3);
  expect(b.damageCounters).toBe(3);
  expect(s.events.at(-1)).toMatchObject({ type: "damageCountersPlaced", count: 3 });
});

it("checks the named switch target, Trainer source and condition immunity independently", () => {
  const { s, tx, b, B, bb, take } = fixture();
  B.protections = { preventTrainerEffects: true };
  B.immuneConditions = true;
  combatOps.condition(tx, "B", { kind: "burn" });
  expect(b.conditions.burn).toBeNull();
  expect(combatOps.placeCounters(tx, "B", b, 1)).toBe(1);
  s.staging.push({
    card: take("A", "cn:5"),
    owner: "A",
    purpose: "in_use_trainer",
    frameId: "test",
    disposal: "discard",
  });
  expect(combatOps.placeCounters(tx, "B", b, 1)).toBe(0);
  expect(boardOps.swap(tx, "B", 0, "active", { source: "trainer" })).toBe(false);
  bb.protections = { preventSwitch: true };
  expect(boardOps.swap(tx, "B", 0, "bench", { source: "attack" })).toBe(false);
  expect(boardOps.swap(tx, "B", 0, "active", { source: "attack" })).toBe(true);
  expect(s.players.B.active).toBe(bb);
});

it("leaves a protected opponent in play, without suppressing rule removals", () => {
  const { s, tx, b, B } = fixture();
  B.protections = { preventAttackEffects: true };
  s.window = "A5";
  const hand = [...s.players.B.hand];
  boardOps.removeEntity(tx, "B", b, "hand", true);
  expect(s.players.B.active).toBe(b);
  expect(s.players.B.hand).toEqual(hand);
  expect(s.events.at(-1)).toEqual({ type: "effectBlocked", seat: "B", target: b.id, count: 1 });
  boardOps.leavePlay(tx, "B", b);
  expect(s.players.B.active).toBeNull();
  expect(s.players.B.discard).toContain(b.layers[0]!.card);
});

it("attributes borrowed Supporter text to a Trainer, independently of the Ability host", () => {
  const { s, tx, b, a, B, take } = fixture();
  attachmentOps.bind(tx, take("B", "cn:8"), b, "deck");
  flowOps.pushFrame(tx, [], [a.layers[0]!.card], "M");
  s.progress.borrowed = { card: take("A", "cn:5"), from: "own_hand", parent: s.stack[0]!.frameId };
  expect(combatOps.placeCounters(tx, "B", b, 2)).toBe(2);
  B.protections = { preventTrainerEffects: true };
  combatOps.condition(tx, "B", { kind: "burn" });
  expect(b.conditions.burn).toBeNull();
  expect(combatOps.placeCounters(tx, "B", b, 1)).toBe(0);
  expect(b.damageCounters).toBe(2);
});

it("removes transferred counters before announcing the blocked placement", () => {
  const { s, tx, a, b, B } = fixture();
  s.window = "A5";
  B.protections = { preventAttackEffects: true };
  a.damageCounters = 3;
  flowOps.pushFrame(tx, [], [a.layers[0]!.card], "A7");
  combatOps.selectTransferTarget(tx, 0);
  combatOps.selectTransferTarget(tx, 0);
  expect(combatOps.moveCounters(tx, 2).blocked).toBe(true);
  expect(a.damageCounters).toBe(1);
  expect(b.damageCounters).toBe(0);
  expect(s.events.slice(-2)).toEqual([
    { type: "damageCountersRemoved", seat: "A", source: a.id, count: 2 },
    { type: "effectBlocked", seat: "B", target: b.id, count: 2 },
  ]);
});

it("guards behavior writes and never hands a hook the transaction or raw board operations", () => {
  const { s, tx, b, B, take } = fixture();
  const energy = take("B", "cn:8");
  attachmentOps.bind(tx, energy, b, "deck");
  b.damageCounters = 3;
  B.protections = { preventAttackEffects: true };
  s.window = "A5";
  const retained = withRuleOps(tx, (commands) => {
    expect(Object.isFrozen(commands)).toBe(true);
    for (const key of ["s", "tx", "journal", "moveCards", "remove", "bind"]) {
      expect(commands).not.toHaveProperty(key);
    }
    expect(commands.board.heal({ seat: "B", id: b.id }, 20)).toBe(0);
    commands.board.detach({ seat: "B", id: b.id }, energy);
    commands.board.dealEffectCounters({ seat: "B", id: b.id }, 2);
    expect(commands.board.leavePlay({ seat: "B", id: b.id }, "deck")).toEqual({ blocked: true });
    return commands;
  });
  expect(b.damageCounters).toBe(3);
  expect(b.attachments[0]?.card).toBe(energy);
  expect(s.players.B.active).toBe(b);
  expect(s.events.filter((e) => e.type === "effectBlocked")).toHaveLength(4);
  expect(() => retained.board.leavePlay({ seat: "B", id: b.id }, "deck")).toThrow(/expired/);
});
