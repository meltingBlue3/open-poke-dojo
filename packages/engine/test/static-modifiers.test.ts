import { expect, it } from "vitest";
import {
  clone,
  embrace,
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
import { initial, Mutation } from "./mutation-fixture.js";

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
        defs.map((d, i) => [i + 1, { printId: i + 1, gameplayId: d.gameplayId }]),
      ),
      definitions: Object.fromEntries(defs.map((d) => [d.gameplayId, d])),
    },
    decks: { A: [1, 2, 5, 6, 7, 8, 7, 7, 7, 7, 7, 7], B: [3, 4, 5, 6, 7, 8, 7, 7, 7, 7, 7, 7] },
    random: { version: "xoshiro128ss-v1", seed: [1, 2, 3, 4] },
  };
  const s = initial(config),
    m = new Mutation(s);
  for (const seat of ["A", "B"] as const) {
    const p = s.players[seat];
    m.placeOnBench(seat, p.deck.shift()!);
    p.active = p.bench.shift()!;
    m.placeOnBench(seat, p.deck.shift()!);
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
  const take = (seat: SeatId, print: number) => {
    const p = s.players[seat],
      i = p.deck.findIndex((id) => s.instances[id]!.printId === print);
    if (i < 0) throw Error("fixture card missing");
    return p.deck.splice(i, 1)[0]!;
  };
  const setStadium = (fields: Partial<CardDefinition>) => {
    Object.assign(s.config.content.definitions.Stadium!, fields);
    if (!s.stadium) s.stadium = { card: take("A", 6), owner: "A", enteredAtCommit: 0 };
  };
  const bindTool = (fields: Partial<CardDefinition> = {}) => {
    Object.assign(s.config.content.definitions.Tool!, fields);
    m.bind(take("A", 5), a, "deck");
  };
  const bindEnergy = (fields: Partial<CardDefinition> = {}) => {
    Object.assign(s.config.content.definitions["Special energy"]!, fields);
    m.bind(take("A", 8), a, "deck");
  };
  const A = pokemon(s, a),
    AB = pokemon(s, ab),
    B = pokemon(s, b),
    BB = pokemon(s, bb);
  return { s, m, a, b, ab, bb, A, AB, B, BB, take, setStadium, bindTool, bindEnergy };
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
    card: i < 2 ? null : take("B", 7),
  }));
  expect(queryStaticAttackCost(s, a, move)).toEqual({ waived: false, colorlessReduction: 4 });
  expect(queryEffectiveAttackCost(s, a, move)).toEqual([5]);
  expect(queryEffectiveAttackCost(s, a, { ...move, id: "other" })).toEqual([5, 11, 11]);
  A.abilities.push(
    slot("lost", {
      staticModifiers: [{ kind: "waive_attack_cost", scope: "self", minLostZone: 2 }],
    }),
  );
  s.players.A.lostZone.push(take("A", 7));
  expect(queryEffectiveAttackCost(s, a, move)).toEqual([5]);
  B.ruleTags = [];
  expect(queryEffectiveAttackCost(s, a, move)).toEqual([5, 11]);
  s.players.A.lostZone.push(take("A", 7));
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
  A.abilities.push(slot("embrace", { rule: "embrace" }));
  s.players.A.discard.push(take("A", 7));
  a.damageCounters = 5;
  expect(remainingHP(s, a)).toBe(50);
  expect(embrace(s, "A").some((x) => x.target === 0)).toBe(true);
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
  expect(legalActions(s, "A").some((x) => x.kind === "embrace" && x.target === 0)).toBe(false);
  setStadium({ staticModifiers: [] });
  AB.abilities.push(slot("gravity", { staticModifiers: [maxHP] }));
  expect(remainingHP(s, a)).toBe(20);
  expect(embrace(s, "A").some((x) => x.target === 0)).toBe(false);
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
  B.abilities.push(slot("gas", { rule: "gas" }));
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
  expect(validActivation({ ...manual, behavior: "rewrite" })).toBe(false);
  expect(
    validActivation({ ...manual, staticModifiers: [{ kind: "max_hp", scope: "self", delta: 30 }] }),
  ).toBe(false);
  expect(validActivation({ ...manual, staticModifiers: [] })).toBe(true);
});

it("uses the actual reduced declaration for a copied A4 bench hit, filtering and capping recipients", () => {
  const { s, m, A, B, a, b, take } = fixture();
  const declared: AttackSlotDefinition = {
    id: "copy",
    name: "Copy",
    damage: 0,
    cost: [11, 11],
    copyOpponentAttack: true,
  };
  const body: AttackSlotDefinition = {
    id: "snare",
    name: "Snare",
    damage: 10,
    cost: [4, 4, 4],
    extraEnergyBenchDamage: { cost: [5], damage: 30, targetCount: 2, traits: ["VSTAR"] },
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
  m.attack(declared.id, a.layers.at(-1)!.card, false);
  m.copyAttack(b.layers.at(-1)!.card, body.id);
  const exec = executingAttack(s, declared.id);
  expect(exec).toMatchObject({ declared: { id: "copy" }, body: { id: "snare" } });
  const targets = () => damageTargets(s, exec);
  m.bind(take("A", 7), a, "deck");
  expect(targets().count).toBe(0);
  m.bind(take("A", 7), a, "deck");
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
  s.players.A.hand.push(take("A", 5));
  const playable = () => legalActions(s, "A").some((action) => action.kind === "trainer");
  A.ruleTags = ["ex"];
  AB.ruleTags = ["V"];
  expect(playable()).toBe(false);
  AB.ruleTags = ["ex", "V"];
  expect(playable()).toBe(true);
});
