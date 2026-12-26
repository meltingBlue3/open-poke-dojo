import { readView } from "../behaviors/view.js";
import { isHandCost } from "../domain/costs.js";
import type { CardInstanceId } from "../domain/identity.js";
import type { ResolutionFrame } from "../resolution/frame.js";
import type { Position } from "../state/model.js";
import { definition } from "../state/board.js";

/** Scripted discard actions keep the public source in place until payment commits. */
export function isPendingMainSource(s: Position, f: ResolutionFrame, card: CardInstanceId) {
  if (isHandCost(f.nodes[f.stepIndex])) return s.players[f.controller].hand.includes(card);
  if (
    f.sourceCards.length !== 1 ||
    f.nodes.length !== 1 ||
    !s.players[f.controller].discard.includes(card)
  )
    return false;
  const node = f.nodes[0];
  if (node?.kind !== "behavior" || node.id !== definition(s, card).script || node.params)
    return false;
  const script = s.behaviors?.get(node.id);
  return (
    !!script?.passiveZones?.includes("discard") &&
    !!script.legalMainActions &&
    !!script.effectExecute &&
    !!script.canExecuteEffect?.(readView(s), f.controller, card)
  );
}
