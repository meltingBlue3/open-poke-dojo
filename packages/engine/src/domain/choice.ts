import type { EffectNode } from "../resolution/frame.js";

// An opt-in filtered choice promises only options whose leading operation can
// be preflighted without inspecting hidden cards. Unknown entry operations
// must not silently pass. Later effects can legitimately do nothing.
export function supportsAvailabilityEntry(node: EffectNode | undefined): boolean {
  switch (node?.kind) {
    case "discard_hand_cards":
    case "inspect_discard_opponent_hand":
    case "switch_active":
    case "remove_field_card":
      return true;
    case "recover_discard":
      return !node.excludePaidCards;
    case "sequence":
    case "batch":
      return supportsAvailabilityEntry(node.nodes[0]);
    case "choose_one":
      return (
        node.onlyAvailable === true && node.branches.every((b) => supportsAvailabilityEntry(b[0]))
      );
    default:
      return false;
  }
}
