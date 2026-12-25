import type { SeatId } from "../domain/content.js";
import { isHandCost } from "../domain/costs.js";
import type { CardInstanceId } from "../domain/identity.js";
import type { ResolutionFrame } from "../resolution/frame.js";
import type { Action, MatchState } from "../state/model.js";
import { definition, ref } from "../state/board.js";

export function discardRecoveryChoices(s: MatchState, seat: SeatId, source: CardInstanceId) {
  const p = s.players[seat];
  if (!p.discard.includes(source)) return null;
  const d = definition(s, source),
    spec = d.discardRecovery;
  if (!spec || !Number.isSafeInteger(spec.discardCost) || spec.discardCost < 1) return null;
  const options = p.hand.flatMap((id, i) =>
    spec.excludeSameName && definition(s, id).name === d.name ? [] : [ref(s, seat, i)],
  );
  return options.length < spec.discardCost ? null : { options, count: spec.discardCost };
}

export function discardRecoveryActions(s: MatchState, seat: SeatId): Action[] {
  return s.players[seat].discard.flatMap((source, index) =>
    discardRecoveryChoices(s, seat, source) ? [{ kind: "recover_discard", index }] : [],
  );
}

export function isPendingMainSource(s: MatchState, f: ResolutionFrame, card: CardInstanceId) {
  if (isHandCost(f.nodes[f.stepIndex])) return s.players[f.controller].hand.includes(card);
  // Internal recovery frame: the source remains in the public discard until the
  // entire payment and return can be committed together.
  return (
    f.sourceCards.length === 1 &&
    f.nodes.length === 1 &&
    f.nodes[0]?.kind === "discard_recovery" &&
    !!discardRecoveryChoices(s, f.controller, card)
  );
}
