import { isDeepStrictEqual } from "node:util";
import { evolutionHeader, DEFAULT_AUDITED_DECISIONS } from "./decision-defaults.js";
import type { RawSlotRecord, ReviewedIdentity } from "./types.js";
import type { DecisionContext, Match } from "./decision-context.js";
type ActionContext = {
  ctx: DecisionContext;
  target: Match;
  slot: RawSlotRecord | undefined;
  identity: ReviewedIdentity | undefined;
};
type Assessment = { supported: boolean; matches: boolean };
function confirmGrantedAttack(input: ActionContext): Assessment {
  const { target, slot } = input;
  const { dec, rawValue, slotKey } = target;
  const { precondition: p, scope, adoptedValue } = dec;

  const { cleaned, findings } = input.ctx;
  const { trainer } = cleaned;
  let matches = rawValue === p.expectedRawValue;
  let supported = false;
  const grant = cleaned.grantedPowers[0];
  supported =
    isDeepStrictEqual(scope.printIds, evolutionHeader.scope.printIds) &&
    scope.slotOrder === 1 &&
    scope.sourceSystem === evolutionHeader.scope.sourceSystem &&
    scope.dataset === evolutionHeader.scope.dataset &&
    isDeepStrictEqual(p, evolutionHeader.precondition) &&
    isDeepStrictEqual(adoptedValue, evolutionHeader.adoptedValue);
  matches =
    matches &&
    slot?.originalOrder === scope.slotOrder &&
    trainer?.adoptedSubtype === "pokemon_tool" &&
    !trainer.conflicts.length &&
    cleaned.grantedPowers.length === 1 &&
    grant?.sourceSlotKey === slotKey &&
    grant.powerKind === "attack" &&
    !!grant.effect &&
    !grant.title &&
    !grant.name &&
    !grant.symbols &&
    findings.some((f) => f.slotKey === slotKey && f.code === "incomplete_grant");
  return { supported, matches };
}
function confirmZeroCost(input: ActionContext): Assessment {
  const { target, slot, identity } = input;
  const { dec, rawValue } = target;
  const { precondition: p, scope, adoptedValue } = dec;
  const fp = p.fieldPath;

  let matches = rawValue === p.expectedRawValue;
  let supported = false;
  const attack = p.expectedAttack;
  supported =
    fp === "abilityCost" &&
    !!attack &&
    !!identity &&
    !!scope.slotOrder &&
    p.expectedCardType === "1" &&
    p.expectedRawValue === null &&
    p.expectedMissingness === "missing_key" &&
    isDeepStrictEqual(adoptedValue, []);
  matches =
    matches &&
    !!attack &&
    !!slot &&
    attack.abilityName === slot.rawName &&
    attack.abilityDamage === slot.damage?.raw &&
    attack.abilityText === slot.rawText &&
    slot.cost?.missingness === "missing_key";
  return { supported, matches };
}
function interpretCostCode12(input: ActionContext): Assessment {
  const { target, slot, identity } = input;
  const { dec, rawValue } = target;
  const { precondition: p, scope, adoptedValue } = dec;
  const fp = p.fieldPath;

  let matches = rawValue === p.expectedRawValue;
  let supported = false;
  const attack = p.expectedAttack;
  supported =
    fp === "abilityCost" &&
    !!attack &&
    !!scope.slotOrder &&
    !!identity &&
    p.expectedRawValue === "6,6,11,12" &&
    isDeepStrictEqual(adoptedValue, DEFAULT_AUDITED_DECISIONS[1]!.adoptedValue);
  matches =
    matches &&
    !!attack &&
    !!slot &&
    attack.abilityName === slot.rawName &&
    attack.abilityText === slot.rawText &&
    attack.abilityDamage === slot.damage?.raw &&
    slot.cost?.hasCode12 === true;
  return { supported, matches };
}
function reclassifyTrainerSubtype(input: ActionContext): Assessment {
  const { target, slot, identity } = input;
  const { dec, rawValue } = target;
  const { precondition: p, scope, adoptedValue } = dec;
  const fp = p.fieldPath;
  const { d, cleaned } = input.ctx;
  const { trainer } = cleaned;
  let matches = rawValue === p.expectedRawValue;
  let supported = false;
  supported =
    fp === "detail.trainerType" &&
    (scope.slotOrder === undefined || scope.slotOrder === slot?.originalOrder) &&
    adoptedValue === "pokemon_tool" &&
    !!identity?.ruleText &&
    p.expectedRawValue === "1" &&
    p.requireOldToolBoilerplate === true;
  target.fixed =
    rawValue === "4" && trainer?.rawSubtype === "pokemon_tool" && trainer.rawLabel === "宝可梦道具";
  matches =
    !!trainer &&
    trainer.conflicts.length === 0 &&
    identity?.ruleText === d["ruleText"] &&
    trainer.adoptedSubtype === "pokemon_tool" &&
    (target.fixed || (matches && trainer.rawLabel === "物品" && trainer.reclassifiedFromRaw));
  return { supported, matches };
}
function supplementBaseField(input: ActionContext): Assessment {
  const { target } = input;
  const { dec, rawValue } = target;
  const { precondition: p, scope, adoptedValue } = dec;
  const fp = p.fieldPath;
  const { findings, cleaned } = input.ctx;
  const { baseFacts } = cleaned;
  let matches = rawValue === p.expectedRawValue;
  let supported = false;
  supported =
    fp === "detail.retreatCost" &&
    baseFacts.printedCategory === "pokemon" &&
    scope.slotOrder === undefined &&
    typeof adoptedValue === "number" &&
    Number.isSafeInteger(adoptedValue) &&
    adoptedValue >= 0;
  target.fixed = rawValue === adoptedValue && baseFacts.retreatCost === adoptedValue;
  matches =
    target.fixed ||
    (matches &&
      baseFacts.retreatCost === null &&
      (p.expectedMissingness ?? "missing_key") === baseFacts.retreatMissingness &&
      findings.some((f) => f.code === "missing_retreat_cost" && f.fieldPath === fp));
  return { supported, matches };
}
function keepRawAndRestrict(input: ActionContext): Assessment {
  const { target } = input;
  const { dec, rawValue } = target;
  const { precondition: p, scope } = dec;
  const fp = p.fieldPath;
  const { d } = input.ctx;

  const matches = rawValue === p.expectedRawValue;
  let supported = false;
  supported =
    fp.startsWith("detail.") && scope.slotOrder === undefined && Object.hasOwn(d, fp.slice(7));
  return { supported, matches };
}
export function assessAction(input: ActionContext): Assessment {
  switch (input.target.dec.actionType) {
    case "confirm_granted_attack":
      return confirmGrantedAttack(input);
    case "confirm_zero_cost":
      return confirmZeroCost(input);
    case "interpret_cost_code12":
      return interpretCostCode12(input);
    case "reclassify_trainer_subtype":
      return reclassifyTrainerSubtype(input);
    case "supplement_base_field":
      return supplementBaseField(input);
    case "keep_raw_and_restrict":
      return keepRawAndRestrict(input);
    default:
      return {
        supported: false,
        matches: input.target.rawValue === input.target.dec.precondition.expectedRawValue,
      };
  }
}
