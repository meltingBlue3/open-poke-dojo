import { isDeepStrictEqual } from "node:util";
import { evolutionHeader } from "./decision-defaults.js";
import type { Match, DecisionContext } from "./decision-context.js";
function compareGroup(group: Match[]) {
  const byId = new Map(group.map((m) => [m.dec.decisionId, m]));
  const superseded = new Set<string>();
  let conflict = byId.size !== group.length;
  for (const m of group) {
    const path = new Set<string>();
    let current: Match | undefined = m;
    while (current?.dec.supersedesDecisionId) {
      const id: string = current.dec.supersedesDecisionId;
      if (path.has(id)) {
        conflict = true;
        break;
      }
      path.add(id);
      superseded.add(id);
      current = byId.get(id);
    }
  }
  return { superseded, conflict };
}
function selectGroup(group: Match[], ctx: DecisionContext) {
  const { record, block } = ctx;
  const { superseded, conflict } = compareGroup(group);
  const active = group.filter((m) => !superseded.has(m.dec.decisionId));
  const first = active[0] ?? group[0]!;
  const { dec, slotKey } = first;
  const fp = dec.precondition.fieldPath;
  if (
    conflict ||
    active.some(
      (m) =>
        m.dec.actionType !== dec.actionType ||
        !isDeepStrictEqual(m.dec.adoptedValue, dec.adoptedValue),
    )
  ) {
    for (const m of group)
      record(m, "conflict_unresolved", "Incompatible decisions on same target");
    block(
      "decision_conflict_unresolved",
      fp,
      slotKey,
      "Incompatible decisions",
      group.map((m) => m.dec.decisionId),
    );
    return undefined;
  }
  for (const m of group) {
    if (superseded.has(m.dec.decisionId))
      record(m, "superseded", "Replaced by matching approved decision");
    else if (m.fixed)
      record(m, "not_needed_upstream_fixed", "Source already provides approved value");
    else record(m, "applied", dec.actionType);
  }

  return first;
}
export function applyGroups(groups: Map<string, Match[]>, ctx: DecisionContext) {
  const { cleaned, block, rec } = ctx;
  const { printId } = rec;
  let approvedTool = false;
  let grantedPowers = cleaned.grantedPowers;
  let trainer = cleaned.trainer;
  let baseFacts = cleaned.baseFacts;

  for (const group of groups.values()) {
    const first = selectGroup(group, ctx);
    if (!first) continue;
    const { dec, slotKey } = first;
    const fp = dec.precondition.fieldPath;
    if (first.fixed) continue;
    if (dec.actionType === "reclassify_trainer_subtype") approvedTool = true;
    if (dec.actionType === "confirm_granted_attack")
      grantedPowers = grantedPowers.map((g) =>
        g.sourceSlotKey === slotKey
          ? { ...g, adoptedAttack: structuredClone(evolutionHeader.adoptedValue) }
          : g,
      );
    if (dec.actionType === "keep_raw_and_restrict")
      block("decision_restriction", fp, slotKey, dec.decisionId, first.rawValue);
    if (dec.actionType === "supplement_base_field")
      baseFacts = { ...baseFacts, retreatCost: dec.adoptedValue as number };
    resolveFindings(first, ctx);
  }
  if (trainer?.reclassifiedFromRaw && !approvedTool) {
    block(
      "trainer_reclassification_pending",
      "detail.trainerType",
      printId + ":T:1",
      "No applicable classification decision",
      trainer.rawCode,
    );
    trainer = { ...trainer, adoptedSubtype: "unclassified", reclassifiedFromRaw: false };
  }

  return { grantedPowers, trainer, baseFacts };
}
function resolveFindings(first: Match, ctx: DecisionContext) {
  const { findings, resolved } = ctx;
  const { dec, slotKey } = first;
  const fp = dec.precondition.fieldPath;
  for (const f of findings) {
    if (f.slotKey !== slotKey) continue;
    if (
      (dec.actionType === "confirm_granted_attack" &&
        f.code === "incomplete_grant" &&
        f.fieldPath === fp) ||
      (dec.actionType === "confirm_zero_cost" && f.code === "attack_missing_cost") ||
      (dec.actionType === "interpret_cost_code12" && f.code === "attack_cost_code12") ||
      (dec.actionType === "supplement_base_field" &&
        f.code === "missing_retreat_cost" &&
        f.fieldPath === fp)
    )
      resolved.add(f.findingKey);
  }
}
