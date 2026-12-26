import type { InPlayEntityRecord } from "../../state/model.js";
import { ownerOf } from "../../modifiers/active.js";
import { canAffectTarget, type TargetCause } from "../../modifiers/protection.js";
import { type EngineTx, emit } from "./core.js";

export function recordBlocked(tx: EngineTx, target: InPlayEntityRecord, count: number) {
  emit(tx, { type: "effectBlocked", seat: ownerOf(tx.s, target), target: target.id, count });
  return { blocked: true } as const;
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
