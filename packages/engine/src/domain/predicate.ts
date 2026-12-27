import { hasRuleBox, type CardDefinition, type RuleTag } from "./content.js";
import type { CurrentRole, EnergyAttributeCode as Energy } from "./identity.js";

type Pokemon = Extract<CardDefinition, { category: "pokemon" }>;

type EntityState = { damageCounters: number; attachments?: readonly { role: CurrentRole }[] };

/** Matches a definition, or the current form and optional damage/attachment state of an entity. */
export type CardPredicate =
  | { kind: "category"; value: CardDefinition["category"] }
  | { kind: "subtype"; value: Extract<CardDefinition, { category: "trainer" }>["subtype"] }
  | { kind: "basic" | "hasRuleBox" | "hasDamageCounters" | "hasEnergy"; value: boolean }
  | { kind: "stage"; value: NonNullable<Pokemon["stage"]> }
  | { kind: "attribute"; value: Energy }
  | { kind: "hasTrait" | "excludeTrait"; value: RuleTag }
  | { kind: "name" | "namePrefix"; value: string }
  | { kind: "hasAttackName"; value: string }
  | { kind: "all" | "any"; predicates: CardPredicate[] }
  | { kind: "not"; predicate: CardPredicate };

function matchesStage(def: CardDefinition, value: NonNullable<Pokemon["stage"]>) {
  return def.category === "pokemon" && (def.stage ?? (def.basic ? "basic" : undefined)) === value;
}

export function matchesCardPredicate(
  def: CardDefinition,
  pred: CardPredicate,
  entity?: EntityState,
): boolean {
  switch (pred.kind) {
    case "all":
      return pred.predicates.every((p) => matchesCardPredicate(def, p, entity));
    case "any":
      return pred.predicates.some((p) => matchesCardPredicate(def, p, entity));
    case "not":
      return !matchesCardPredicate(def, pred.predicate, entity);
    case "hasAttackName":
      return def.category === "pokemon" && def.attacks.some((attack) => attack.name === pred.value);
    default:
      return matchesLeaf(def, pred, entity);
  }
}

function hasAttachmentEnergy(entity?: EntityState) {
  return !!entity?.attachments?.some(
    (a) => a.role === "basic_energy" || a.role === "special_energy",
  );
}

function matchesLeaf(
  def: CardDefinition,
  pred: Exclude<CardPredicate, { kind: "all" | "any" | "not" | "hasAttackName" }>,
  entity?: EntityState,
): boolean {
  switch (pred.kind) {
    case "category":
      return def.category === pred.value;
    case "subtype":
      return def.category === "trainer" && def.subtype === pred.value;
    case "basic":
      return "basic" in def && def.basic === pred.value;
    case "stage":
      return matchesStage(def, pred.value);
    case "attribute":
      return def.category === "pokemon" && def.attribute === pred.value;
    case "hasRuleBox":
      return hasRuleBox(def) === pred.value;
    case "hasDamageCounters":
      // Physical cards outside the field have no damage counters.
      return (entity?.damageCounters ?? 0) > 0 === pred.value;
    case "hasEnergy":
      return hasAttachmentEnergy(entity) === pred.value;
    case "hasTrait":
      return !!def.ruleTags?.includes(pred.value);
    case "excludeTrait":
      return !def.ruleTags?.includes(pred.value);
    case "name":
      return def.name === pred.value;
    case "namePrefix":
      return def.name.startsWith(pred.value);
  }
}

/** Both constraints apply to the current Pokemon form, including past plan assignments. */
export function matchesEnergyHost(
  def: CardDefinition,
  rule: { hostTrait?: RuleTag; hostPredicate?: CardPredicate },
  host?: EntityState,
) {
  return (
    (!rule.hostTrait || !!def.ruleTags?.includes(rule.hostTrait)) &&
    (!rule.hostPredicate || matchesCardPredicate(def, rule.hostPredicate, host))
  );
}
