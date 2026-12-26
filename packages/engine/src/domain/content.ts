import type {
  RULE_TAGS,
  ABILITY_RULES,
  ABILITY_MECHANICS,
  STADIUM_RULES,
  POKEMON_STAGES,
  TRAINER_REQUIREMENTS,
} from "./constants.js";
import type { ConditionSpec } from "../conditions/index.js";
import { costFree, validCosts } from "./costs.js";
export { costFree, isHandCost, mandatoryCost, validCosts } from "./costs.js";
import type { StaticModifierSpec } from "../modifiers/static.js";
import type { ValueExpr } from "./expr.js";
import type { EffectNode, Protections } from "../resolution/frame.js";
import type {
  CardPrintId,
  GameplayCardId,
  EnergyAttributeCode,
  AbilitySlotId,
  CardDefinitionId,
} from "./identity.js";
export const seats = Object.freeze(["A", "B"] as const);
export type SeatId = (typeof seats)[number];
export const other = (s: SeatId): SeatId => (s === "A" ? "B" : "A");
export type ProjectedRole =
  { role: "player"; seat: SeatId } | { role: "spectator" | "public_replay" };
export type ObserverRole = ProjectedRole | { role: "verifier" };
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
export type RuleTag = (typeof RULE_TAGS)[number];
export interface AbilitySlotDefinition {
  /** Serializable reference to a registered L5 behavior. */
  behavior?: string;
  staticModifiers?: StaticModifierSpec[];
  rule?: (typeof ABILITY_RULES)[number];
  knockoutCounters?: number;
  activation?: {
    trigger: "manual" | "hand_to_bench" | "hand_evolution";
    position?: "active" | "bench";
    requiresEnergy?: EnergyAttributeCode;
    afterOpponentKnockout?: boolean;
    endTurn?: boolean;
    effect: EffectNode[];
  };
  quota?: "entity" | "unlimited" | { group: string };
  powerKind?: "vstar" | "gx";
  mechanic?: (typeof ABILITY_MECHANICS)[number];

  id: AbilitySlotId;
  name: string;
}
export interface AttackSlotDefinition {
  prizeOrEnergyDamage?: {
    kind: "reveal_prize" | "discard_hand_energy" | "lost_board_energy";
    attribute: EnergyAttributeCode;
    per: number;
  };
  altCostIfOpponentTrait?: { trait: RuleTag; cost: EnergyAttributeCode[] };
  alternateCost?: { when: "moved_to_active_this_turn"; cost: EnergyAttributeCode[] };
  coinDamage?: { count: number | ValueExpr; per: number };
  /** Damage adds per adopted Heads before the first Tails (no fixed count). */
  coinDamageUntilTails?: { per: number };
  ignoreResistance?: boolean;
  minLostZone?: number;
  copyOpponentAttack?: boolean;
  copyOwnBenchAttack?: RuleTag;
  requiresSupporter?: string;
  benchDamage?: number;
  /** Apply benchDamage to every matching opponent Benched entity without selecting targets. */
  benchDamageAll?: boolean;
  extraEnergyBenchDamage?: {
    cost: EnergyAttributeCode[];
    damage: number;
    targetCount?: number;
    traits?: RuleTag[];
  };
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
  /** Additive damage: base = damage + evaluateValueExpr(damageExpr). */
  damageExpr?: ValueExpr;
  preDamageSwitch?: "self" | "opponent";
  preDamageEffect?: EffectNode[];
  /** Add per unit of the named pre-damage step's actual completed count to base damage. */
  preDamageCount?: { step: number; per: number };
  requiresBench?: boolean;
  rpsDamage?: boolean;
  firstTurn?: boolean;
  failOnTails?: boolean;
  discardBefore?: boolean;
  powerKind?: "vstar" | "gx";

  externalCheck?: boolean;
  a5Effect?: EffectNode[];
  extraEnergyEffect?: {
    cost: EnergyAttributeCode[];
    effect: EffectNode[];
    replace?: boolean;
  };
  id: string;
  name: string;
  cost: EnergyAttributeCode[];
  damage: number;
}
export type CardDefinition = GameplayCard & {
  staticModifiers?: StaticModifierSpec[];
  discardRecovery?: { discardCost: number; excludeSameName?: boolean };
  definitionId: CardDefinitionId;
  name: string;
  ruleTags?: RuleTag[];
  hasRuleBox?: boolean;
  immuneConditions?: boolean;
  cannotRetreat?: boolean;
  prizes?: number;
  energyProfile?: {
    units: EnergyAttributeCode[][];
    override?: { when: "other_special_energy" | "stage2"; units: EnergyAttributeCode[][] };
    text?: "jet" | "recycle" | "reversal" | "turbo" | "capture" | "aurora" | "gift";
    hostTrait?: RuleTag;
    protectAbilities?: boolean;
    hpBonusAttribute?: EnergyAttributeCode;
    damageOutAttribute?: EnergyAttributeCode;
    damageOutActiveOnly?: boolean;
    onHandAttach?: { hostAttribute?: EnergyAttributeCode; effect: EffectNode[] };
    onActiveAttackDamageAttribute?: EnergyAttributeCode;
  };
  asAttachment?: "special_energy" | "pokemon_tool";
  hostName?: string;
  prizeDelta?: number;
  festivalGrounds?: boolean;
  supporterKey?: string;
  setup?: "second" | "active" | "ban" | "optional";
  prizeEffect?: "bonus" | "coin" | "dream";
  survivalTool?: boolean;
  /** A6 responses whose controller is the damaged host's owner. */
  onActiveAttackDamage?: EffectNode[];
  boomerang?: boolean;
  forest?: boolean;
  burnLock?: boolean;
  retreatWhileImmobilized?: boolean;
  hpBonus?: number;
  hpBonusBasicOnly?: boolean;
  damageOut?: number;
  preserveOnEvolution?: ConditionSpec["kind"][];
  grant?: AbilitySlotDefinition;
  grantedAttacks?: AttackSlotDefinition[];
  discardAtTurnEnd?: boolean;
  stadiumRule?: (typeof STADIUM_RULES)[number];
  candy?: boolean;
  asPokemon?: Extract<CardDefinition, { category: "pokemon" }>;
} & (
    | {
        category: "pokemon";
        protections?: Protections;
        basic: boolean;
        stage?: (typeof POKEMON_STAGES)[number];
        evolvesFrom?: string;
        /** Content audit annotation; runtime evolution still checks the printed predecessor. */
        offRosterEvolution?: true;
        skipFrom?: string;
        vunionGroup?: string;
        vunionPart?: 1 | 2 | 3 | 4;
        hp: number;
        attribute: EnergyAttributeCode;
        weakness: { attribute: EnergyAttributeCode; factor: number } | null;
        resistance: { attribute: EnergyAttributeCode; amount: number } | null;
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
        requires: (typeof TRAINER_REQUIREMENTS)[number];
      }
    | { category: "energy"; basic: boolean; provides?: EnergyAttributeCode[] }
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
const incompatibleActivation = Object.freeze([
  "knockoutCounters",
  "mechanic",
  "rule",
] as const) satisfies readonly (keyof AbilitySlotDefinition)[];
function hasPassiveAbility(a: AbilitySlotDefinition) {
  return (
    a.behavior !== undefined ||
    !!a.staticModifiers?.length ||
    incompatibleActivation.some((key) => !!a[key])
  );
}
export function validActivation(ability: AbilitySlotDefinition) {
  const spec = ability.activation;
  if (!spec) return true;
  if (
    hasPassiveAbility(ability) ||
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
const ruleBoxTags: readonly RuleTag[] = Object.freeze([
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
  !!(d.hasRuleBox || d.ruleTags?.some((t) => ruleBoxTags.includes(t)));
export const isBasic = (d: CardDefinition) =>
  d.category === "pokemon" && d.basic && (!d.stage || d.stage === "basic");
export const canBenchBasic = (d: CardDefinition) =>
  isBasic(d) && d.setup !== "ban" && d.setup !== "optional";
function validEnergyEffects(d: CardDefinition) {
  const profile = d.energyProfile;
  const spec = profile?.onHandAttach;
  if (d.category === "energy" && !d.provides?.length && !profile?.units.length) return false;
  if (spec && (profile?.text === "capture" || !spec.effect.length || !spec.effect.every(costFree)))
    return false;
  return validDamageResponse(d);
}
function validDamageResponse(d: CardDefinition) {
  const special = d.energyProfile?.onActiveAttackDamageAttribute !== undefined;
  const effects = d.onActiveAttackDamage;
  if (!effects) return !special;
  if (!effects.length || !effects.every(costFree)) return false;
  if (special) return d.category === "energy" && !d.basic;
  return (
    (d.category === "trainer" && d.subtype === "pokemon_tool") || d.asAttachment === "pokemon_tool"
  );
}

function validCardEffects(d: CardDefinition) {
  if (!validEnergyEffects(d)) return false;
  const abilities = d.category === "pokemon" ? d.abilities : d.asPokemon?.abilities;
  if (abilities?.some((a) => !validActivation(a)) || (d.grant && !validActivation(d.grant)))
    return false;
  if (d.category === "trainer") return validCosts(d.effect);
  if (d.category !== "pokemon") return true;
  return (
    !!attackSlots(d) &&
    d.attacks.every((a) =>
      [a.a5Effect, a.preDamageEffect, a.extraEnergyEffect?.effect].every(
        (nodes) => !nodes || nodes.every(costFree),
      ),
    )
  );
}
export function validateDeck(deck: number[], c: MatchContentBundle, r: MatchRuleset) {
  if (deck.length !== r.deckSize) return false;
  const definitions = deck.flatMap((id) => {
    const p = c.prints[id];
    if (
      !Number.isSafeInteger(id) ||
      p?.printId !== id ||
      (r.format && !p.formats?.includes(r.format))
    )
      return [];
    const d = lookup(c, id);
    return d?.gameplayId === p.gameplayId && validCardEffects(d) ? [d] : [];
  });
  if (definitions.length !== deck.length) return false;
  if (
    (["radiant", "ace_spec"] as const).some(
      (tag) => definitions.filter((d) => d.ruleTags?.includes(tag)).length > 1,
    )
  )
    return false;
  const counts = new Map<string, number>();
  for (const d of definitions) {
    if (d.category !== "energy" || !d.basic || d.ruleTags?.includes("prism_star")) {
      const count = (counts.get(d.name) ?? 0) + 1;
      if (count > (d.ruleTags?.includes("prism_star") ? 1 : r.copyLimit)) return false;
      counts.set(d.name, count);
    }
  }
  return definitions.some((d) => isBasic(d) && !d.setup);
}
