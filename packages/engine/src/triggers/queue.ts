import type { Position, InPlayEntityRecord } from "../state/model.js";
import type { CardInstanceId, FormId, InPlayEntityId } from "../domain/identity.js";
import { collectActiveScripts } from "../behaviors/active.js";
import { readView } from "../behaviors/view.js";
import type { Reaction, ScriptSource } from "../behaviors/hooks.js";
import type { SeatId } from "../domain/content.js";
import type { EffectNode } from "../resolution/frame.js";
export interface Trigger {
  type: "attached" | "evolved" | "moved_active";
  originZone: "hand" | "deck" | "discard" | "attachment" | "prizes" | "bench";
  targetSlot: "active" | "bench";
  entityId: InPlayEntityId;
  formId: FormId;
  card: CardInstanceId;
  /** Slots already offered for this entry only, independent of the turn quota. */
  offered?: string[];
  deferred?: { source: CardInstanceId; seat: SeatId; nodes: EffectNode[] };
}
type BoundReaction = { source: ScriptSource; effect: Reaction };
export const isDeferred = (t: Trigger) => t.type === "moved_active" || !!t.deferred;

export function reactions(
  s: Position,
  host: InPlayEntityRecord,
  trigger: Trigger,
  retainedPoison: boolean,
): BoundReaction[] {
  if (trigger.formId !== host.layers.at(-1)?.id) return [];
  const result: BoundReaction[] = [];
  const attached = trigger.type === "attached";
  const moved = trigger.type === "moved_active";
  const targetSeat: SeatId = s.instances[trigger.card]!.owner;
  if (attached && trigger.originZone !== "hand") return [];
  for (const { source, script } of collectActiveScripts(
    s,
    attached ? "didAttachFromHand" : moved ? "didMoveToActive" : "didEvolve",
  )) {
    if (
      attached
        ? source.zone !== "stadium" &&
          !source.ability &&
          (source.host !== host || source.card !== trigger.card)
        : source.host !== host
    )
      continue;
    const ctx = readView({ ...source, trigger, target: host, targetSeat });
    const effect = attached
      ? script.didAttachFromHand!(ctx)
      : moved
        ? script.didMoveToActive!(ctx)
        : script.didEvolve!(readView({ ...source, trigger, retainedPoison }));
    if (effect) result.push({ source, effect });
  }
  return result;
}
