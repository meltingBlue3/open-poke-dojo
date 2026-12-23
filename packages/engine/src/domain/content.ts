import type { EffectNode, HandCost, Protections } from "../resolution/frame.js";
import type {
  CardDefinitionId,
  GameplayCardId,
  CardPrintId,
  AbilitySlotId,
  EnergyAttributeCode as Energy,
} from "./identity.js";
export const seats = ["A", "B"] as const;
export type SeatId = (typeof seats)[number];
export const other = (s: SeatId): SeatId => (s === "A" ? "B" : "A");
export type ObserverRole =
  { role: "player"; seat: SeatId } | { role: "spectator" | "public_replay" | "verifier" };
export type ZoneName =
  | "hand"
  | "deck"
  | "discard"
  | "active"
  | "bench"
  | "prizes"
  | "attachment"
  | "staging"
  | "lost_zone";
export type FormatId = string;
export interface CardPrint {
  formats?: FormatId[];
  printId: CardPrintId;
  gameplayId: GameplayCardId;
}
export interface GameplayCard {
  gameplayId: GameplayCardId;
}
export type RuleTag =
  | "ex"
  | "V"
  | "VSTAR"
  | "VMAX"
  | "V-UNION"
  | "GX"
  | "tag_team"
  | "EX"
  | "radiant"
  | "ace_spec"
  | "prism_star"
  | "future"
  | "ancient"
  | "rapid_strike"
  | "single_strike"
  | "fusion_strike"
  | "tera"
  | "ultra_beast";
export interface AbilitySlotDefinition {
  rule?:
    | "block_items_and_tools"
    | "protect_bench_damage"
    | "checkup_counters_on_abilities"
    | "free_basic_retreat"
    | "opposing_basics"
    | "festival"
    | "repeat"
    | "harmony"
    | "embrace"
    | "gas"
    | "basic_lock"
    | "survive"
    | "rewrite"
    | "poison_sac"
    | "sleep_heal"
    | "nightmare"
    | "double_sleep"
    | "burn_lock"
    | "rps_block"
    | "reroll"
    | "exempt"
    | "other_exempt"
    | "perfection";
  /** While this ability is effective, allied attackers of this type hit the opposing Active harder. */
  damageAura?: { attribute: Energy; amount: number };
  damageReduction?:
    { trait: RuleTag; amount: number; nonStacking?: boolean } | { selfOnly: true; amount: number };
  knockoutCounters?: number;
  removeWeaknessForAttribute?: Energy;
  weaknessOverride?: { targetAttribute: Energy; attribute: Energy; factor: number };
  reduceColorlessByOpponentPrizes?: string;
  reduceColorlessByOpponentV?: boolean;
  waiveAttackCost?: { minLostZone: number };
  activation?: {
    trigger: "manual" | "hand_to_bench" | "hand_evolution";
    position?: "active" | "bench";
    requiresEnergy?: Energy;
    afterOpponentKnockout?: boolean;
    endTurn?: boolean;
    effect: EffectNode[];
  };
  quota?: "entity" | "unlimited" | { group: string };
  powerKind?: "vstar" | "gx";
  mechanic?:
    | "stadium_lock"
    | "devolve"
    | "heal"
    | "search"
    | "expand_tools"
    | "suppress_box"
    | "suppress_active";

  id: AbilitySlotId;
  name: string;
}
export interface AttackSlotDefinition {
  prizeOrEnergyDamage?: {
    kind: "reveal_prize" | "discard_hand_energy" | "lost_board_energy";
    attribute: Energy;
    per: number;
  };
  altCostIfOpponentTrait?: { trait: RuleTag; cost: Energy[] };
  ignoreResistance?: boolean;
  minLostZone?: number;
  copyOpponentAttack?: boolean;
  copyOwnBenchAttack?: RuleTag;
  requiresSupporter?: string;
  benchDamage?: number;
  benchDamageTraits?: RuleTag[];
  damageTarget?: "any_opponent" | "opponent_bench";
  targetCount?: number;
  selfBenchDamage?: number;
  selfDamage?: number;
  extraPrizeOnBasicKnockout?: number;
  extraPrizeOnKnockout?: number;
  extraPrizeOnTraitKnockout?: { traits: RuleTag[]; count: number };
  discardTopDamage?: { count: number; perEnergy: number };
  ignoreWeakness?: boolean;
  ignoreDefenderEffects?: boolean;
  damageBonus?:
    | { kind: "self_energy" | "own_board_energy"; attribute: Energy; per: number }
    | { kind: "opponent_taken_prizes"; per: number }
    | { kind: "opponent_trait"; trait: RuleTag; damage: number }
    | { kind: "own_stadium"; damage: number }
    | { kind: "own_attached_named"; name: string; per: number }
    | {
        kind:
          | "self_counters"
          | "both_benches"
          | "opponent_bench"
          | "opponent_energy"
          | "both_active_energy";
        per: number;
      }
    | { kind: "opponent_hand_trainers"; per: number }
    | { kind: "extra_energy"; units: number; damage: number };
  preDamageSwitch?: "self" | "opponent";
  preDamageEffect?: EffectNode[];
  requiresBench?: boolean;
  rpsDamage?: boolean;
  firstTurn?: boolean;
  failOnTails?: boolean;
  discardBefore?: boolean;
  powerKind?: "vstar" | "gx";

  externalCheck?: boolean;
  a5Effect?: EffectNode[];
  extraEnergyEffect?: { cost: Energy[]; effect: EffectNode[]; replace?: boolean };
  id: string;
  name: string;
  cost: Energy[];
  damage: number;
}
export type CardDefinition = GameplayCard & {
  definitionId: CardDefinitionId;
  name: string;
  ruleTags?: RuleTag[];
  hasRuleBox?: boolean;
  immuneConditions?: boolean;
  cannotRetreat?: boolean;
  prizes?: number;
  energyProfile?: {
    units: Energy[][];
    override?: { when: "other_special_energy" | "stage2"; units: Energy[][] };
    text?: "jet" | "recycle" | "reversal" | "turbo" | "capture" | "aurora" | "gift";
    hostTrait?: RuleTag;
    protectAbilities?: boolean;
    hpBonusAttribute?: Energy;
    damageOutAttribute?: Energy;
    damageOutActiveOnly?: boolean;
  };
  asAttachment?: "special_energy" | "pokemon_tool";
  hostName?: string;
  prizeDelta?: number;
  festivalGrounds?: boolean;
  supporterKey?: string;
  setup?: "second" | "active" | "ban" | "optional";
  prizeEffect?: "bonus" | "coin" | "dream";
  survivalTool?: boolean;
  boomerang?: boolean;
  forest?: boolean;
  burnLock?: boolean;
  retreatReduction?: number;
  retreatWhileImmobilized?: boolean;
  hpBonus?: number;
  hpBonusBasicOnly?: boolean;
  damageOut?: number;
  damageToActiveV?: number;
  damageToActiveTraits?: { traits: RuleTag[]; amount: number };
  preserveOnEvolution?: ("sleep" | "poison" | "burn" | "confusion" | "paralysis")[];
  grant?: AbilitySlotDefinition;
  grantedAttacks?: AttackSlotDefinition[];
  discardAtTurnEnd?: boolean;
  stadiumRule?:
    | "expand"
    | "shrink"
    | "suppress_energy"
    | "suppress_tools"
    | "knockouts_to_lost"
    | "discard_replacing_stadium";
  candy?: boolean;
  asPokemon?: Extract<CardDefinition, { category: "pokemon" }>;
} & (
    | {
        category: "pokemon";
        protections?: Protections;
        basic: boolean;
        stage?: "basic" | "stage1" | "stage2" | "vstar" | "vmax" | "vunion";
        evolvesFrom?: string;
        /** Content audit annotation; runtime evolution still checks the printed predecessor. */
        offRosterEvolution?: true;
        skipFrom?: string;
        vunionGroup?: string;
        vunionPart?: 1 | 2 | 3 | 4;
        hp: number;
        attribute: Energy;
        weakness: { attribute: Energy; factor: number } | null;
        resistance: { attribute: Energy; amount: number } | null;
        retreat: number;
        attacks: AttackSlotDefinition[];
        abilities: AbilitySlotDefinition[];
      }
    | {
        category: "trainer";
        subtype: "item" | "supporter" | "pokemon_tool" | "stadium";
        immuneToHandTrainerEffects?: boolean;
        pairPlayCount?: 2;
        firstTurnOnly?: boolean;
        maxOpponentPrizes?: number;
        minLostZone?: number;
        requiresMoreRemainingPrizes?: boolean;
        effect: EffectNode[];
        requires:
          | "deck"
          | "hand_or_deck"
          | "deck_or_stadium"
          | "either_hand"
          | "bench"
          | "opponent_bench"
          | "either_bench"
          | "none";
      }
    | { category: "energy"; basic: boolean; provides?: Energy[] }
  );
export interface MatchRuleset {
  /** Rules for the opening player’s first turn, independent of card-specific exceptions. */
  firstTurn?: { attack: boolean; supporter: boolean };
  toolsAreItems?: boolean;
  format?: FormatId;
  strictCombinationAdmission?: boolean;
  granular?: boolean;
  version: string;
  trainerCheck?: boolean;
  deckSize: 60;
  benchSize: 5;
  prizeCount: 6;
  copyLimit: 4;
}
export interface MatchContentBundle {
  /** Content review blocks only rosters containing all listed definitions. */
  unresolvedCombinations?: CardDefinitionId[][];
  version: string;
  prints: Record<number, CardPrint>;
  definitions: Record<string, CardDefinition>;
}
export function unresolvedCombination(c: MatchContentBundle, prints: number[]) {
  return !!unresolvedGroup(c, prints);
}
export function unresolvedGroup(c: MatchContentBundle, prints: number[]) {
  if (!c.unresolvedCombinations?.length) return undefined;
  const definitions = new Set(prints.map((id) => lookup(c, id).definitionId));
  return c.unresolvedCombinations.find(
    (group) => group.length > 0 && group.every((id) => definitions.has(id)),
  );
}
export function lookup(c: MatchContentBundle, id: number) {
  return c.definitions[c.prints[id]!.gameplayId]!;
}
export function attackSlots(d: Extract<CardDefinition, { category: "pokemon" }>) {
  const ids = [...d.attacks, ...d.abilities].map((x) => x.id);
  if (ids.some((id) => !id) || new Set(ids).size !== ids.length) return null;
  return new Map(d.attacks.map((a) => [a.id, a]));
}
// Costs belong to the declaration, never to a branch entered after commitment.
export function isHandCost(node?: EffectNode): node is HandCost {
  return node?.kind === "pay_discard_cost" || node?.kind === "pay_lost_zone_cost";
}
export function costFree(node: EffectNode): boolean {
  switch (node.kind) {
    case "additional_discard":
    case "pay_lost_zone_cost":
    case "pay_discard_cost":
      return false;
    case "conditional":
      return [...node.then, ...(node.otherwise ?? [])].every(costFree);
    case "choose_order":
    case "choose_one":
      return node.branches.every((branch) => branch.every(costFree));
    case "bench_from_discard":
      return (node.onPlaced ?? []).every(costFree);
    case "random_branch":
      return [...node.heads, ...node.tails].every(costFree);
    default:
      return !("nodes" in node) || node.nodes.every(costFree);
  }
}
export function validActivation(ability: AbilitySlotDefinition) {
  const spec = ability.activation;
  if (!spec) return true;
  if (
    ability.knockoutCounters ||
    ability.removeWeaknessForAttribute !== undefined ||
    ability.damageReduction ||
    ability.damageAura ||
    ability.mechanic ||
    ability.rule ||
    ability.reduceColorlessByOpponentPrizes ||
    ability.reduceColorlessByOpponentV ||
    ability.waiveAttackCost ||
    ability.weaknessOverride ||
    !spec.effect.length ||
    !(spec.trigger === "manual" ? validCosts(spec.effect) : spec.effect.every(costFree))
  )
    return false;
  if (spec.trigger === "manual") return !!ability.quota;
  return (
    // A single entry event is already scoped to its entering entity.
    (ability.quota === undefined ||
      ability.quota === "entity" ||
      (spec.trigger === "hand_to_bench" &&
        typeof ability.quota === "object" &&
        spec.effect.length === 1 &&
        spec.effect[0]?.kind === "optional")) &&
    !spec.position &&
    !spec.endTurn &&
    !ability.powerKind &&
    spec.requiresEnergy === undefined &&
    !spec.afterOpponentKnockout
  );
}
export function mandatoryCost(nodes: EffectNode[]) {
  let total = 0;
  for (const node of nodes) {
    if (!isHandCost(node)) break;
    total += node.count;
  }
  return total;
}
export function validCosts(nodes: EffectNode[]) {
  let leading = true;
  let unfiltered = false;
  let generalEnergy = false;
  return nodes.every((n) => {
    if (n.kind === "additional_discard")
      return nodes.length === 1 && n.unpaid.every(costFree) && n.paid.every(costFree);
    if (isHandCost(n)) {
      // Pay restricted costs first so a preceding free choice cannot strand a later payment.
      if (n.filter && unfiltered) return false;
      if (n.filter === "fire_energy" && generalEnergy) return false;
      if (n.filter === "energy") generalEnergy = true;
      if (!n.filter) unfiltered = true;
      return leading && Number.isSafeInteger(n.count) && n.count > 0;
    }
    leading = false;
    return costFree(n);
  });
}
const ruleBoxTags: ReadonlySet<RuleTag> = new Set([
  "ex",
  "V",
  "VSTAR",
  "VMAX",
  "V-UNION",
  "GX",
  "EX",
  "radiant",
  "prism_star",
  "tera",
]);
export const hasRuleBox = (d: CardDefinition) =>
  !!(d.hasRuleBox || d.ruleTags?.some((t) => ruleBoxTags.has(t)));
export const isBasic = (d: CardDefinition) =>
  d.category === "pokemon" && d.basic && (!d.stage || d.stage === "basic");
export const canBenchBasic = (d: CardDefinition) =>
  isBasic(d) && d.setup !== "ban" && d.setup !== "optional";
export function validateDeck(deck: number[], c: MatchContentBundle, r: MatchRuleset) {
  if (deck.length !== r.deckSize) return false;
  let radiant = 0,
    ace = 0;
  const counts = new Map<string, number>();
  for (const id of deck) {
    if (!Number.isSafeInteger(id) || c.prints[id]?.printId !== id) return false;
    const d = lookup(c, id);
    if (!d || d.gameplayId !== c.prints[id]!.gameplayId) return false;
    if (r.format && !c.prints[id]!.formats?.includes(r.format)) return false;
    if (d.ruleTags?.includes("radiant") && ++radiant > 1) return false;
    if (d.ruleTags?.includes("ace_spec") && ++ace > 1) return false;
    if (d.category === "energy" && !d.provides?.length && !d.energyProfile?.units.length)
      return false;
    const abilities = d.category === "pokemon" ? d.abilities : d.asPokemon?.abilities;
    if (abilities?.some((a) => !validActivation(a)) || (d.grant && !validActivation(d.grant)))
      return false;
    if (d.category !== "energy" || !d.basic || d.ruleTags?.includes("prism_star")) {
      if (
        d.category === "pokemon"
          ? !attackSlots(d) ||
            d.attacks.some((a) =>
              [
                ...(a.a5Effect ?? []),
                ...(a.preDamageEffect ?? []),
                ...(a.extraEnergyEffect?.effect ?? []),
              ].some((node) => !costFree(node)),
            )
          : d.category === "trainer" && !validCosts(d.effect)
      )
        return false;
      const count = (counts.get(d.name) ?? 0) + 1;
      if (count > (d.ruleTags?.includes("prism_star") ? 1 : r.copyLimit)) return false;
      counts.set(d.name, count);
    }
  }
  return deck.some((id) => isBasic(lookup(c, id)) && !lookup(c, id).setup);
}
