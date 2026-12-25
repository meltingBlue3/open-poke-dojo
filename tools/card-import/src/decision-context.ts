import type { CleanedPrintIntermediate } from "./cleaning.js";
import type { CorrectionDecision, DecisionApplication, FrozenRawRecord } from "./types.js";
export type Environment = {
  region: string;
  language: string;
  effectiveAt: string;
  sourceSystem?: string;
  dataset?: string;
};
export type Match = {
  dec: CorrectionDecision;
  slotKey: string | null;
  rawValue: unknown;
  fixed: boolean;
};
export function createDecisionContext(
  rec: FrozenRawRecord,
  cleaned: CleanedPrintIntermediate,
  env: Environment,
) {
  const { printId } = rec;
  const d = rec.parsedDetail ?? {};
  const applications: DecisionApplication[] = [];
  const findings = [...cleaned.findings];
  const resolved = new Set<string>();
  const block = (
    code: string,
    fieldPath: string,
    slotKey: string | null,
    message: string,
    rawValue: unknown,
  ) => {
    findings.push({
      findingKey: [printId, slotKey ?? "print", fieldPath, code, message].join(":"),
      printId,
      slotKey,
      fieldPath,
      code,
      severity: "blocking_print",
      message,
      rawValue,
    });
  };
  const record = (
    { dec, slotKey, rawValue }: Match,
    outcome: DecisionApplication["outcome"],
    reason: string,
  ) => {
    applications.push({
      decisionId: dec.decisionId,
      revision: dec.revision,
      printId,
      slotKey,
      fieldPath: dec.precondition.fieldPath,
      rawValue,
      outcome,
      reason,
      evidence: dec.evidence,
      ...(outcome === "applied" ? { adoptedValue: structuredClone(dec.adoptedValue) } : {}),
    });
  };

  return { rec, cleaned, env, d, applications, findings, resolved, block, record };
}
export type DecisionContext = ReturnType<typeof createDecisionContext>;
