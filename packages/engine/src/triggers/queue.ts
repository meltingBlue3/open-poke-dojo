import type { MatchState, InPlayEntityRecord } from "../state/model.js";
import type { CardInstanceId, FormId, InPlayEntityId } from "../domain/identity.js";
import { definition } from "../state/queries.js";
import { queryEffectiveAbilities, suppressed } from "../modifiers/index.js";
export interface Trigger {
  type: "attached" | "evolved";
  originZone: "hand" | "deck" | "discard" | "attachment" | "prizes";
  targetSlot: "active" | "bench";
  entityId: InPlayEntityId;
  formId: FormId;
  card: CardInstanceId;
}
export function reaction(s: MatchState, e: InPlayEntityRecord, t: Trigger) {
  if (t.originZone !== "hand" || t.formId !== e.layers.at(-1)?.id) return;
  if (
    t.type === "attached" &&
    t.targetSlot === "bench" &&
    !suppressed(s, e) &&
    definition(s, t.card).energyProfile?.text === "jet"
  )
    return "switch";
  if (
    t.type === "evolved" &&
    s.window === "M" &&
    queryEffectiveAbilities(s, e).some((a) => a.mechanic === "devolve")
  )
    return "devolve";
}
