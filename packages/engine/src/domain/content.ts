import type { CardPredicate } from "./predicate.js";
import type { ScriptParams } from "../behaviors/types.js";
import type {
  RULE_TAGS,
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
import * as Id from "./identity.js";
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
  printId: Id.CardPrintId;
  gameplayId: Id.GameplayCardId;
}
export interface GameplayCard {
  gameplayId: Id.GameplayCardId;
}
export type RuleTag = (typeof RULE_TAGS)[number];
export type ScriptRef = string | { id: string; params?: ScriptParams };
export function scriptId(ref: ScriptRef): string;
export function scriptId(ref?: ScriptRef): string | undefined;
export function scriptId(ref?: ScriptRef): string | undefined {
  return typeof ref === "string" ? ref : ref?.id;
}
export function scriptParams(ref?: ScriptRef): ScriptParams | undefined {
  return typeof ref === "object" ? ref?.params : undefined;
}
export interface AbilitySlotDefinition {
  /** Serializable reference to a registered L5 behavior. */
  script?: ScriptRef;
  staticModifiers?: StaticModifierSpec[];
  knockoutCounters?: number;
  activation?: {
    trigger: "manual" | "hand_to_bench" | "hand_evolution";
    position?: "active" | "bench";
    requiresEnergy?: Id.EnergyAttributeCode;
    afterOpponentKnockout?: boolean;
    endTurn?: boolean;
    effect: EffectNode[];
  };
  quota?: "entity" | "unlimited" | { group: string };
  powerKind?: "vstar" | "gx";

  id: Id.AbilitySlotId;
  name: string;
}
export type AttackTargets = { predicate?: CardPredicate } & (
  | { zone: "any_opponent" | "opponent_bench"; count?: number }
  | { benchDamage: number; all?: boolean; count?: number; traits?: RuleTag[] }
  | {
      extraEnergy: {
        cost: Id.EnergyAttributeCode[];
        damage: number;
        targetCount?: number;
        traits?: RuleTag[];
      };
    }
);
export interface AttackSlotDefinition {
  id: string;
  name: string;
  cost: Id.EnergyAttributeCode[];
  damage: number;
  script?: ScriptRef;
  powerKind?: "vstar" | "gx";
  alternateCost?: { cost: Id.EnergyAttributeCode[] } & (
    { when: "moved_to_active_this_turn" } | { when: "opponent_trait"; trait: RuleTag }
  );
  requirements?: { minLostZone?: number; supporter?: string; bench?: boolean; firstTurn?: boolean };
  copy?:
    | { from: "opponent" }
    | { from: "bench"; trait: RuleTag; predicate?: CardPredicate }
    | { from: "bench"; trait?: RuleTag; predicate: CardPredicate };
  targets?: AttackTargets;
  recoil?: { user?: number; bench?: number };
  ignore?: { weakness?: boolean; resistance?: boolean; defenderEffects?: boolean };
  prizeBonus?: { count: number; where?: CardPredicate };
  /** Additive D1 damage before attacker and defender modifiers. */
  damageExpr?: ValueExpr;
  coin?: "fail_on_tails" | { count: number | ValueExpr | "until_tails"; per: number };
  preDamageSwitch?: "self" | "opponent";
  preDamageEffect?: EffectNode[];
  /** Use the resolved count once. A delayed removal keeps the selected cards attached through D6. */
  preDamageCount?: { step: number; per: number; removeAfter?: "lost_zone" };
  a5Effect?: EffectNode[];
  extraEnergyEffect?: { cost: Id.EnergyAttributeCode[]; effect: EffectNode[]; replace?: boolean };
}
export type CardDefinition = GameplayCard & {
  script?: ScriptRef;
  staticModifiers?: StaticModifierSpec[];
  definitionId: Id.CardDefinitionId;
  name: string;
  ruleTags?: RuleTag[];
  hasRuleBox?: boolean;
  immuneConditions?: boolean;
  cannotRetreat?: boolean;
  prizes?: number;
  energyProfile?: {
    units: Id.EnergyAttributeCode[][];
    override?: { when: "other_special_energy" | "stage2"; units: Id.EnergyAttributeCode[][] };
    hostTrait?: RuleTag;
    hostPredicate?: CardPredicate;
    protectAbilities?: boolean;
    hpBonusAttribute?: Id.EnergyAttributeCode;
    damageOutAttribute?: Id.EnergyAttributeCode;
    damageOutActiveOnly?: boolean;
    onHandAttach?: { hostAttribute?: Id.EnergyAttributeCode; effect: EffectNode[] };
    onActiveAttackDamageAttribute?: Id.EnergyAttributeCode;
  };
  asAttachment?: "special_energy" | "pokemon_tool";
  hostName?: string;
  prizeDelta?: number;
  supporterKey?: string;
  setup?: "second" | "active" | "ban" | "optional";
  prizeEffect?: "bonus" | "coin" | "dream";
  /** A6 responses whose controller is the damaged host's owner. */
  onActiveAttackDamage?: EffectNode[];
  retreatWhileImmobilized?: boolean;
  hpBonus?: number;
  hpBonusBasicOnly?: boolean;
  damageOut?: number;
  preserveOnEvolution?: ConditionSpec["kind"][];
  grant?: AbilitySlotDefinition;
  grantedAttacks?: AttackSlotDefinition[];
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
        attribute: Id.EnergyAttributeCode;
        weakness: { attribute: Id.EnergyAttributeCode; factor: number } | null;
        resistance: { attribute: Id.EnergyAttributeCode; amount: number } | null;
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
    | { category: "energy"; basic: boolean; provides?: Id.EnergyAttributeCode[] }
  );
export interface MatchRuleset {
  /** Rules for the opening player’s first turn, independent of card-specific exceptions. */
  firstTurn?: { attack: boolean; supporter: boolean };
  toolsAreItems?: boolean;
  format?: FormatId;
  strictCombinationAdmission?: boolean;
  granular?: boolean;
  /** Frozen at opening so older logs still consume their final promotion decision. */
  skipDecidedPromotion?: boolean;
  version: string;
  trainerCheck?: boolean;
  deckSize: 60;
  benchSize: 5;
  prizeCount: 6;
  copyLimit: 4;
}
export interface MatchContentBundle {
  /** Content review blocks only rosters containing all listed definitions. */
  unresolvedCombinations?: Id.CardDefinitionId[][];
  version: string;
  prints: Record<string, CardPrint>;
  definitions: Record<string, CardDefinition>;
}
export function unresolvedCombination(c: MatchContentBundle, prints: string[]) {
  return !!unresolvedGroup(c, prints);
}
export function unresolvedGroup(c: MatchContentBundle, prints: string[]) {
  if (!c.unresolvedCombinations?.length) return undefined;
  const definitions = new Set(prints.map((id) => lookup(c, id).definitionId));
  return c.unresolvedCombinations.find(
    (group) => group.length > 0 && group.every((id) => definitions.has(id)),
  );
}
export function lookup(c: MatchContentBundle, id: Id.CardPrintId) {
  return c.definitions[c.prints[id]!.gameplayId]!;
}
export function attackSlots(d: Extract<CardDefinition, { category: "pokemon" }>) {
  const ids = [...d.attacks, ...d.abilities].map((x) => x.id);
  if (ids.some((id) => !id) || new Set(ids).size !== ids.length) return null;
  return new Map(d.attacks.map((a) => [a.id, a]));
}
const incompatibleActivation = Object.freeze([
  "knockoutCounters",
] as const) satisfies readonly (keyof AbilitySlotDefinition)[];
function hasPassiveAbility(a: AbilitySlotDefinition) {
  return (
    a.script !== undefined ||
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
  if (profile?.hostPredicate && (d.category !== "energy" || d.basic)) return false;
  if (d.category === "energy" && !d.provides?.length && !profile?.units.length) return false;
  if (spec && (d.script || !spec.effect.length || !spec.effect.every(costFree))) return false;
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
export function validateDeck(deck: Id.CardPrintId[], c: MatchContentBundle, r: MatchRuleset) {
  if (deck.length !== r.deckSize) return false;
  const definitions = deck.flatMap((id) => {
    const p = c.prints[id];
    if (!Id.isCardPrintId(id) || p?.printId !== id || (r.format && !p.formats?.includes(r.format)))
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
