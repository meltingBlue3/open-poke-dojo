import {
  requestSchema,
  policySchema,
  printTable,
  day,
  modeSchema,
  type Policy,
  type PrintFacts,
  type Request,
} from "./model.js";
import { physical, tag } from "./evaluate-physical.js";
import { reprintAssessment, localPracticeAssessment } from "./evaluate-practice.js";
export type { Finding } from "./evaluate-physical.js";

function indexPrints(prints: PrintFacts[]) {
  return new Map(prints.map((p) => [p.key, p]));
}
// Validate once, then resolve multiple prints without rescanning the whole catalog.
export function compileEligibility(policyInput: unknown, printsInput: unknown) {
  const policy = policySchema.parse(policyInput),
    byKey = indexPrints(printTable.parse(printsInput));
  return (key: string, on: string, mode: Request["mode"]) =>
    resolve(policy, byKey, key, day.parse(on), modeSchema.parse(mode));
}
export function evaluatePolicy(input: unknown) {
  const r = requestSchema.parse(input);
  return resolve(r.policy, indexPrints(r.prints), r.key, r.on, r.mode);
}
function resolve(
  policy: Policy,
  byKey: Map<string, PrintFacts>,
  key: string,
  on: string,
  mode: Request["mode"],
) {
  const p = byKey.get(key);
  if (!p) throw Error("Missing subject print: " + key);
  const strict = tag(physical(policy, p, on), p, policy);
  const { decision: reprintDecision, practiceWitness } =
    mode === "practice"
      ? reprintAssessment(policy, byKey, p, on, strict)
      : { decision: strict, practiceWitness: undefined };
  const decision =
    mode === "practice"
      ? localPracticeAssessment(policy, p, on, strict, reprintDecision)
      : reprintDecision;
  return {
    policyId: policy.id,
    policyRevision: policy.revision,
    on,
    mode,
    print: { key: p.key, revision: p.revision },
    physicalEligibility: strict,
    ...(practiceWitness ? { practiceWitness } : {}),
    decision,
  };
}
