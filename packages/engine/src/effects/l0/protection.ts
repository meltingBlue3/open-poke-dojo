import { queryStaticConditionImmunity } from "../../modifiers/static.js";
import type { Position, InPlayEntityRecord } from "../../state/model.js";
import { ownerOf } from "../../modifiers/active.js";
import { canAffectTarget, type TargetCause } from "../../modifiers/protection.js";
import { type EngineTx, emit } from "./core.js";

export function recordBlocked(tx: EngineTx, target: InPlayEntityRecord, count: number) {
  emit(tx, { type: "effectBlocked", seat: ownerOf(tx.s, target), target: target.id, count });
  return { blocked: true } as const;
}

export function cureStaticConditions(s: Position, e: InPlayEntityRecord) {
  const c = e.conditions;
  for (const key of ["poison", "burn", "exclusive"] as const) {
    const kind = key === "exclusive" ? c.exclusive?.kind : key;
    if (c[key] && kind && queryStaticConditionImmunity(s, e, kind, true)) c[key] = null;
  }
}

/** Only attempted applications emit. Transfers report removal before blocked placement. */
export function checkTarget(
  tx: EngineTx,
  target: InPlayEntityRecord,
  cause: TargetCause = {},
  count = 1,
) {
  if (!canAffectTarget(tx, target, cause)) return recordBlocked(tx, target, count);
}
