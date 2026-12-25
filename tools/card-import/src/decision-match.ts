import { z } from "zod";
import type { CorrectionDecision } from "./types.js";
import type { DecisionContext, Match } from "./decision-context.js";
import { assessAction } from "./decision-action.js";
const instant = z.string().datetime({ offset: true });
function isWithinEffectiveWindow(effectiveAt: string, from: string, to: string | null): boolean {
  if (
    !instant.safeParse(effectiveAt).success ||
    !instant.safeParse(from).success ||
    (to !== null && !instant.safeParse(to).success)
  )
    return false;
  const atMs = Date.parse(effectiveAt);
  const fromMs = Date.parse(from);
  if (Number.isNaN(atMs) || Number.isNaN(fromMs)) return false;
  if (atMs < fromMs) return false;
  if (to !== null) {
    const toMs = Date.parse(to);
    if (Number.isNaN(toMs) || atMs >= toMs) return false;
  }
  return true;
}

function inScope(dec: CorrectionDecision, ctx: DecisionContext) {
  const { scope } = dec;
  const { rec, env } = ctx;
  const { printId } = rec;
  return !(
    dec.status !== "approved" ||
    !scope.printIds.includes(printId) ||
    scope.region !== env.region ||
    scope.language !== env.language ||
    (scope.sourceSystem !== undefined && scope.sourceSystem !== env.sourceSystem) ||
    (scope.dataset !== undefined && scope.dataset !== (env.dataset ?? "cards"))
  );
}
function identityMismatch(
  dec: CorrectionDecision,
  ctx: DecisionContext,
  identity: ReturnType<typeof getIdentity>,
) {
  const { rec, cleaned, d } = ctx;
  const p = dec.precondition;
  return (
    rec.crossLocationIssues.length ||
    !rec.parsedDetail ||
    !rec.parsedList ||
    (p.expectedCardName !== undefined && p.expectedCardName !== cleaned.rawName) ||
    (p.expectedCardType !== undefined && p.expectedCardType !== rec.row.card_type) ||
    (p.identities &&
      (!identity ||
        identity.name !== cleaned.rawName ||
        identity.yorenCode !== rec.row.yoren_code ||
        identity.commodityCode !== rec.row.commodity_code ||
        identity.collectionNumber !== d["collectionNumber"]))
  );
}
function getIdentity(dec: CorrectionDecision, ctx: DecisionContext) {
  return dec.precondition.identities?.[ctx.rec.printId];
}
function matchDecision(dec: CorrectionDecision, ctx: DecisionContext): Match | undefined {
  const { scope, precondition: p, actionType: action } = dec;
  const { cleaned, d, env, record, block } = ctx;
  if (!inScope(dec, ctx)) return;
  const fp = p.fieldPath;
  const slot =
    fp === "abilityCost"
      ? cleaned.rawSlots.find((s) => s.kind === "E" && s.originalOrder === scope.slotOrder)
      : fp === "detail.trainerType" || action === "confirm_granted_attack"
        ? cleaned.rawSlots.find((s) => s.kind === "T")
        : undefined;
  const slotKey = slot?.slotKey ?? null;
  const rawValue =
    fp === "abilityCost"
      ? (slot?.cost?.raw ?? null)
      : fp.startsWith("detail.") && Object.hasOwn(d, fp.slice(7))
        ? d[fp.slice(7)]
        : null;
  const target: Match = { dec, slotKey, rawValue, fixed: false };
  if (!isWithinEffectiveWindow(env.effectiveAt, scope.effectiveFrom, scope.effectiveTo)) {
    record(target, "rejected_out_of_effective_window", "Outside approved interval");
    return;
  }

  const identity = getIdentity(dec, ctx);
  if (identityMismatch(dec, ctx, identity)) {
    record(target, "rejected_identity_mismatch", "Source or reviewed print identity mismatch");
    return;
  }
  const { supported, matches } = assessAction({ ctx, target, slot, identity });
  if (
    !supported ||
    !dec.evidence.trim() ||
    !Number.isSafeInteger(dec.revision) ||
    dec.revision < 1
  ) {
    record(target, "rejected_forbidden_scope", "Unsupported action, evidence or target");
    block("decision_forbidden_scope", fp, slotKey, dec.decisionId, rawValue);
    return;
  }
  if (!matches) {
    record(target, "invalidated_raw_changed", "Reviewed position, text or original value changed");
    block("decision_invalidated_raw_changed", fp, slotKey, dec.decisionId, rawValue);
    return;
  }

  return target;
}
export function collectMatches(decisions: readonly CorrectionDecision[], ctx: DecisionContext) {
  const groups = new Map<string, Match[]>();
  for (const dec of decisions) {
    const target = matchDecision(dec, ctx);
    if (!target) continue;
    const fp = dec.precondition.fieldPath,
      slotKey = target.slotKey;
    const key = JSON.stringify([fp, slotKey]);
    const group = groups.get(key) ?? [];
    group.push(target);
    groups.set(key, group);
  }
  return groups;
}
