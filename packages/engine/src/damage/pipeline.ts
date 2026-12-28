import type { DamageWindow, DamageAdjustment } from "../behaviors/hooks.js";
import type { CardInstanceId } from "../domain/identity.js";
import { Unresolved } from "../domain/unresolved.js";

export interface DamageInput {
  base: number;
  attacker?: number;
  weakness?: number;
  resistance?: number;
  defender?: number;
  bench?: boolean;
  prevented?: boolean;
  adjustments?: Partial<Record<DamageWindow, number>>;
  consumedAttachments?: CardInstanceId[];
}

type Resolved = Omit<DamageAdjustment, "consumeAttachment"> &
  Pick<DamageInput, "consumedAttachments">;
type Query = (step: DamageWindow, amount: number) => Resolved | undefined;

/** Record the resolved deltas, never a callback, so the trace is reproducible from JSON. */
export function calculateDamage(input: DamageInput, query?: Query) {
  const { base, attacker = 0, weakness, resistance, defender = 0, bench } = input;
  const log = { ...input };
  function apply(step: DamageWindow, amount: number) {
    const result = query?.(step, amount);
    if (result?.prevent) log.prevented = true;
    if (result?.consumedAttachments?.length) log.consumedAttachments = result.consumedAttachments;
    const delta = result?.delta ?? input.adjustments?.[step] ?? 0;
    if (!Number.isSafeInteger(delta) || delta % 10)
      throw new Unresolved("invalid damage adjustment");
    if (delta && query) log.adjustments = { ...log.adjustments, [step]: delta };
    return Math.max(0, amount + delta);
  }
  const D1 = apply("D1", Math.max(0, base));
  const D2 = D1 ? apply("D2", Math.max(0, D1 + attacker)) : null;
  const weak = D2 && !bench ? apply("D3", D2 * (weakness ?? 1)) : null;
  const D3 = weakness !== undefined || log.adjustments?.D3 ? weak : null;
  const resist = weak ? apply("D4", Math.max(0, weak - (resistance ?? 0))) : null;
  const D4 = resistance !== undefined || log.adjustments?.D4 ? resist : null;
  const before = D4 ?? D3 ?? D2;
  const D5 = before ? apply("D5", Math.max(0, before + defender)) : null;
  function finish() {
    const final = D5 ? apply("D6", D5) : 0;
    // A reduction to zero still pays, unless the hit itself would have been prevented.
    if (!D5 && log.consumedAttachments && query?.("D6", 0)?.prevent) log.prevented = true;
    if (!log.prevented) return final;
    delete log.consumedAttachments;
    return 0;
  }
  const D6 = finish();
  return { input: log, D1, D2, D3, D4, D5, D6 };
}
export type DamageCalculationTrace = ReturnType<typeof calculateDamage>;
