import type { Position, InPlayEntityRecord } from "../state/model.js";
import type { CardInstanceId, FormId, InPlayEntityId } from "../domain/identity.js";
import { collectActiveScripts } from "../behaviors/active.js";
import { readView } from "../behaviors/view.js";
import type { Reaction } from "../behaviors/hooks.js";
export interface Trigger {
  type: "attached" | "evolved";
  originZone: "hand" | "deck" | "discard" | "attachment" | "prizes";
  targetSlot: "active" | "bench";
  entityId: InPlayEntityId;
  formId: FormId;
  card: CardInstanceId;
}
export function reactions(
  s: Position,
  host: InPlayEntityRecord,
  trigger: Trigger,
  retainedPoison: boolean,
): Reaction[] {
  if (trigger.formId !== host.layers.at(-1)?.id) return [];
  const result: Reaction[] = [];
  const attached = trigger.type === "attached";
  if (attached && trigger.originZone !== "hand") return [];
  for (const { source, script } of collectActiveScripts(
    s,
    attached ? "didAttachFromHand" : "didEvolve",
  )) {
    if (
      attached
        ? source.zone !== "stadium" && (source.host !== host || source.card !== trigger.card)
        : source.host !== host
    )
      continue;
    const effect = attached
      ? script.didAttachFromHand!(readView({ ...source, trigger, target: host }))
      : script.didEvolve!(readView({ ...source, trigger, retainedPoison }));
    if (effect) result.push(effect);
  }
  return result;
}
