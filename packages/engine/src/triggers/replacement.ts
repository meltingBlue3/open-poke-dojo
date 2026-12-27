import type { Position, InPlayEntityRecord } from "../state/model.js";
import type { CardInstanceId } from "../domain/identity.js";
import { definition } from "../state/board.js";
import { suppressed } from "../modifiers/active.js";
import { readView } from "../behaviors/view.js";
import { Unresolved } from "../domain/unresolved.js";
import { scriptId, scriptParams } from "../domain/content.js";

/** Propose replacements while origin, role and suppression are still known. */
export function destination(
  s: Position,
  card: CardInstanceId,
  host?: InPlayEntityRecord,
  knockout = false,
) {
  const d = definition(s, card);
  const candidates = [];
  if (s.stadium) candidates.push(definition(s, s.stadium.card).script);
  for (const tag of d.ruleTags ?? []) candidates.push(s.behaviors?.tagScripts[tag]);
  if (!host || !suppressed(s, host)) candidates.push(d.script);
  let result: "discard" | "lost_zone" | "hand" | undefined;
  for (const ref of candidates) {
    const id = scriptId(ref),
      params = scriptParams(ref);
    const hook = id && s.behaviors?.get(id)?.wouldMoveZone;
    if (!hook) continue;
    const proposal = hook(readView({ s, card, knockout, params, ...(host ? { host } : {}) }));
    if (proposal && result && proposal !== result)
      throw new Unresolved("conflicting discard replacements");
    result = proposal ?? result;
  }
  return result ?? "discard";
}
