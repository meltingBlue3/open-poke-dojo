import type { EffectNode } from "../resolution/frame.js";

// An opt-in filtered choice promises only options whose leading operation can
// be preflighted without inspecting hidden cards. Unknown entry operations
// must not silently pass. Later effects can legitimately do nothing.
export function supportsAvailabilityEntry(node: EffectNode | undefined): boolean {
  switch (node?.kind) {
    case "move_hand":
      return node.count !== "all";
    case "inspect_hand":
      return node.destination === "discard" && node.max !== "all";
    case "switch_active":
    case "remove_field_card":
      return true;
    case "recover_discard":
      return !node.excludePaidCards;
    case "sequence":
      return !node.forEach && !node.repeat && supportsAvailabilityEntry(node.nodes[0]);
    case "choose":
      return (
        node.onlyAvailable === true && node.branches.every((b) => supportsAvailabilityEntry(b[0]))
      );
    default:
      return false;
  }
}
