import type { MatchState, InPlayEntityRecord } from "../state/model.js";
import type { CardInstanceId } from "../domain/identity.js";
import { definition } from "../state/queries.js";
import { suppressed } from "../modifiers/index.js";
export function destination(s: MatchState, card: CardInstanceId, host?: InPlayEntityRecord) {
  const d = definition(s, card);
  if (d.ruleTags?.includes("prism_star")) return "lost_zone";
  if (host && d.energyProfile?.text === "recycle" && !suppressed(s, host)) return "hand";
  return "discard";
}
