import type { PrintedCardCategory } from "@open-poke-dojo/engine";
import { normalizeLoose } from "./text.js";
import { createFindingSink, makeContext } from "./cleaning-context.js";
import { validateSourceFields } from "./cleaning-validate.js";
import { cleanBaseFacts } from "./cleaning-facts.js";
import { detectRuleSignals } from "./cleaning-signals.js";
import { cleanAttacks } from "./cleaning-attacks.js";
import { cleanFeatures, cleanSkills } from "./cleaning-extra-slots.js";
import { cleanTrainer, cleanEnergy } from "./cleaning-card-slots.js";
import type {
  BaseFacts,
  Finding,
  FrozenRawRecord,
  GrantedPowerClue,
  RawSlotRecord,
  RuleSignalHit,
  TrainerClassificationResult,
} from "./types.js";
export { BASIC_ENERGY_ATTRIBUTE_BY_NAME } from "./cleaning-facts.js";
export { parseAttackCost, parseLiteralDamage } from "./cleaning-cost.js";
export { detectRuleSignals } from "./cleaning-signals.js";
function asCardCategory(code: string | null): PrintedCardCategory | "unknown" {
  if (code === "1") return "pokemon";
  if (code === "2") return "trainer";
  if (code === "3") return "energy";
  return "unknown";
}
export interface CleanedPrintIntermediate {
  readonly printId: number;
  readonly rawName: string;
  readonly looseName: string;
  readonly baseFacts: BaseFacts;
  readonly rawSlots: readonly RawSlotRecord[];
  readonly trainer?: TrainerClassificationResult;
  readonly grantedPowers: readonly GrantedPowerClue[];
  readonly ruleSignals: readonly RuleSignalHit[];
  readonly findings: readonly Finding[];
}

/**
 * Stages 3 & 4: Align every print and all its original slots in order,
 * parse numeric/cost/damage/energy/trainer/rule fields, and emit granular findings without losing raw facts.
 */
export function cleanSinglePrint(rec: FrozenRawRecord): CleanedPrintIntermediate {
  const printId = rec.printId;
  const rawName = typeof rec.row.name === "string" ? rec.row.name : "";
  const looseName = normalizeLoose(rawName);
  const d = rec.parsedDetail ?? {};
  const printedCategory = asCardCategory(rec.row.card_type);
  const findings: Finding[] = [];
  const rawSlots: RawSlotRecord[] = [];
  const grantedPowers: GrantedPowerClue[] = [];

  const pushFinding = createFindingSink(printId, findings);
  if (
    rec.crossLocationIssues.length ||
    !rec.parsedDetail ||
    printedCategory === "unknown" ||
    !looseName
  ) {
    pushFinding(
      null,
      "identity",
      rec.crossLocationIssues.length ? "cross_location_mismatch" : "invalid_print_identity",
      "blocking_print",
      rec.crossLocationIssues.join("; ") || "Incomplete print identity",
      { id: rec.row.id, issues: rec.crossLocationIssues, detailParseError: rec.detailParseError },
    );
    return {
      printId,
      rawName,
      looseName,
      findings,
      rawSlots,
      grantedPowers,
      ruleSignals: [],
      baseFacts: {
        printedCategory: "unknown",
        hp: null,
        hpMissingness: "unparseable",
        attributeCode: null,
        attributeName: null,
        attributeSource: "missing",
        evolveText: null,
        retreatCost: null,
        retreatMissingness: "unparseable",
        weaknessType: null,
        weaknessFormula: null,
        weaknessPairStatus: "both_empty",
        resistanceType: null,
        resistanceFormula: null,
        resistancePairStatus: "both_empty",
        regulationMarkText: null,
        hasTrainerHpClue: false,
        currentRoleClues: [],
      },
    };
  }
  const ctx = makeContext(
    printId,
    rawName,
    d,
    printedCategory,
    rawSlots,
    grantedPowers,
    pushFinding,
  );
  validateSourceFields(rec, ctx);
  const { baseFacts, isBasicEnergy } = cleanBaseFacts(ctx);
  const ruleSignals = detectRuleSignals(rawName, printedCategory, d);
  cleanAttacks(ctx);
  cleanFeatures(ctx);
  cleanSkills(ctx, ruleSignals);
  const trainer = cleanTrainer(ctx);
  cleanEnergy(ctx, isBasicEnergy);
  return {
    printId,
    rawName,
    looseName,
    baseFacts,
    rawSlots,
    ...(trainer ? { trainer } : {}),
    grantedPowers,
    ruleSignals,
    findings,
  };
}
