import { other, type SeatId } from "../domain/content.js";
import type { EffectNode } from "../resolution/frame.js";
import type { MatchState } from "../state/model.js";
import { boardTraitCount } from "../state/queries.js";

type Sizes = { hand: number; deck: number };
type Draw = Extract<EffectNode, { kind: "draw_cards" }>;

function drawAvailable(s: MatchState, seat: SeatId, sizes: Sizes, count: Draw["count"]) {
  if (typeof count === "object" && "untilHand" in count) return sizes.hand < count.untilHand;
  if (typeof count === "object" && "untilOwnTrait" in count)
    return sizes.hand < boardTraitCount(s, seat, count.untilOwnTrait);
  return true;
}

// Declaration checks use public zone sizes only. An unconditional return preceding
// a draw changes which sizes that draw must test; an optional return promises nothing.
export function meetsDeckRequirements(s: MatchState, actor: SeatId, nodes: readonly EffectNode[]) {
  const sizes = (seat: SeatId) => ({
    hand: s.players[seat].hand.length,
    deck: s.players[seat].deck.length,
  });
  const zones = { A: sizes("A"), B: sizes("B") };
  // A legal attachment from hand/discard can still resolve even without a follow-up draw.
  const independentAttachment = nodes[0]?.kind === "attach_effect_energy";
  function available(node: EffectNode): boolean {
    if (node.kind === "sequence" || node.kind === "batch") return node.nodes.every(available);
    if (node.kind === "search_deck" && node.destination === "deck_top")
      return zones[actor].deck > 0;
    if (node.kind === "look_top" || node.kind === "attach_deck_energy")
      return independentAttachment || zones[actor].deck > 0;
    if (node.kind !== "return_hand" && node.kind !== "draw_cards") return true;
    const sides =
      node.side === "both"
        ? [actor, other(actor)]
        : [node.side === "opponent" ? other(actor) : actor];
    if (node.kind === "draw_cards")
      return sides.some(
        (seat) =>
          (independentAttachment || zones[seat].deck > 0) &&
          drawAvailable(s, seat, zones[seat], node.count),
      );
    for (const seat of sides) {
      zones[seat].deck += zones[seat].hand;
      zones[seat].hand = 0;
    }
    return true;
  }
  return nodes.every(available);
}
