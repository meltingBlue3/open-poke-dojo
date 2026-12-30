import type {
  CardDefinition,
  EffectNode,
  Protections,
  MatchContentBundle,
  GameplayCardId,
  CardDefinitionId,
} from "@open-poke-dojo/engine";
const eevee = "eevee-60" as GameplayCardId,
  grass = "basic-grass" as GameplayCardId;
export const verificationContent: MatchContentBundle = {
  version: "verification-2",
  prints: {
    "cn:209": { printId: "cn:209", gameplayId: eevee },
    "cn:1": { printId: "cn:1", gameplayId: grass },
  },
  definitions: {
    [eevee]: {
      gameplayId: eevee,
      definitionId: "eevee-v1" as CardDefinitionId,
      name: "伊布",
      category: "pokemon",
      basic: true,
      hp: 60,
      attribute: 11,
      weakness: { attribute: 6, factor: 2 },
      resistance: null,
      retreat: 1,
      abilities: [],
      attacks: [{ id: "D0033", name: "啃咬", cost: [11], damage: 20 }],
    },
    [grass]: {
      gameplayId: grass,
      definitionId: "B01" as CardDefinitionId,
      name: "基本草能量",
      category: "energy",
      basic: true,
      provides: [1],
    },
  },
};
function identity(id: string, name: string) {
  return { gameplayId: id as GameplayCardId, definitionId: id as CardDefinitionId, name };
}
function register(printId: string, d: CardDefinition) {
  verificationContent.prints[printId] = { printId, gameplayId: d.gameplayId };
  verificationContent.definitions[d.gameplayId] = d;
}
function trainer(
  print: string,
  id: string,
  name: string,
  subtype: "item" | "supporter",
  requires: Extract<CardDefinition, { category: "trainer" }>["requires"],
  effect: EffectNode[],
  pairPlayCount?: 2,
) {
  register(print, {
    ...identity(id, name),
    category: "trainer",
    subtype,
    requires,
    effect,
    ...(pairPlayCount ? { pairPlayCount } : {}),
  });
}
const own: EffectNode = { kind: "switch_active", side: "self", target: "active" };
const opponent: EffectNode = { kind: "switch_active", side: "opponent", target: "bench" };
trainer("cn:881", "T0297.2", "高级球", "item", "deck", [
  { kind: "pay_discard_cost", count: 2 },
  { kind: "search_deck", max: 1, filter: "pokemon", reveal: true },
  { kind: "shuffle_deck" },
]);
trainer("cn:9001", "research", "博士的研究", "supporter", "hand_or_deck", [
  { kind: "move_hand", destination: "discard", count: "all" },
  { kind: "draw_cards", count: 7 },
]);
trainer("cn:9002", "switch", "宝可梦交替", "item", "bench", [own]);
trainer("cn:9003", "guzma", "古兹马", "supporter", "opponent_bench", [
  opponent,
  { kind: "dependent", step: 0, nodes: [own] },
]);
trainer("cn:9004", "rope", "离洞绳", "item", "either_bench", [
  { ...opponent, target: "active", chooser: "opponent" },
  own,
]);
trainer("cn:551", "T0462", "特制捕捉器", "item", "opponent_bench", [opponent], 2);
const basic = {
  category: "pokemon",
  basic: true,
  hp: 120,
  attribute: 11,
  weakness: null,
  resistance: null,
  retreat: 1,
  abilities: [],
  attacks: [],
} satisfies Omit<
  Extract<CardDefinition, { category: "pokemon" }>,
  "name" | "definitionId" | "gameplayId"
>;
register("cn:16275", {
  ...basic,
  ...identity("flutter-mane", "振翼发"),
  hp: 90,
  attribute: 5,
  weakness: { attribute: 7, factor: 2 },
  attacks: [
    {
      id: "E0030",
      name: "飞来横祸",
      cost: [11, 11, 11],
      damage: 90,
      a5Effect: [{ kind: "allocate_damage_counters", total: 2 }],
    },
  ],
});
function fixture(id: string, protections: Protections) {
  register(id, {
    ...basic,
    ...identity("fixture-" + id.slice(3), "验证对象" + id.slice(3)),
    protections,
  });
}
fixture("cn:9100", {});
fixture("cn:9101", { preventAttackEffects: true });
fixture("cn:9102", { preventAttackDamage: true });
fixture("cn:9103", { preventTrainerEffects: true });
