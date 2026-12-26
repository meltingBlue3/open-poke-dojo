import type { Position, InPlayEntityRecord } from "../state/model.js";
import type { CardInstanceId } from "../domain/identity.js";
import { definition } from "../state/queries.js";
import { suppressed } from "../modifiers/index.js";
export function destination(
  s: Position,
  card: CardInstanceId,
  host?: InPlayEntityRecord,
  knockout = false,
) {
  if (knockout && s.stadium && definition(s, s.stadium.card).stadiumRule === "knockouts_to_lost")
    return "lost_zone";
  const d = definition(s, card);
  if (d.ruleTags?.includes("prism_star")) return "lost_zone";
  if (host && d.energyProfile?.text === "recycle" && !suppressed(s, host)) return "hand";
  return "discard";
}
