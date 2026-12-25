import { other, type SeatId } from "../domain/content.js";
import type { CardInstanceId } from "../domain/identity.js";
import type { EffectNode } from "../resolution/frame.js";
import type { MatchState, PlayerState } from "../state/model.js";
import { benchMatches, fieldCards, recoverMatch } from "./filters.js";
import { supportsAvailabilityEntry } from "../domain/choice.js";
import { pokemon } from "../state/board.js";

type Choice = Extract<EffectNode, { kind: "choose_one" }>;

function canChooseSwitch(
  s: MatchState,
  p: PlayerState,
  n: Extract<EffectNode, { kind: "switch_active" }>,
) {
  return (
    !!p.active &&
    (!n.basicOnly || pokemon(s, p.active).basic) &&
    p.bench.some((host) => benchMatches(s, host, n))
  );
}

// Declaration looks only at public zone sizes and board information. Once a
// branch takes effect, later steps may legitimately do nothing (e.g. a draw
// after discarding to five or from an empty deck).
function entryAvailable(
  s: MatchState,
  seat: SeatId,
  first: EffectNode | undefined,
  source?: CardInstanceId,
): boolean {
  if (!first || !supportsAvailabilityEntry(first)) return false;
  const side = "side" in first && first.side === "opponent" ? other(seat) : seat;
  const p = s.players[side];
  const hand = p.hand.length - Number(source !== undefined && p.hand.includes(source));
  switch (first.kind) {
    case "discard_hand_cards":
      return hand >= (first.min ?? 1);
    case "inspect_discard_opponent_hand":
      return s.players[other(seat)].hand.length > 0;
    case "switch_active":
      return canChooseSwitch(s, p, first);
    case "recover_discard":
      return p.discard.some((card) => recoverMatch(s, card, first, source));
    case "remove_field_card":
      return fieldCards(s, first, seat).length > 0;
    case "sequence":
    case "batch":
      return entryAvailable(s, seat, first.nodes[0], source);
    case "choose_one":
      return availableChoiceBranches(s, seat, first, source).length > 0;
    default:
      return false;
  }
}

export function availableChoiceBranches(
  s: MatchState,
  seat: SeatId,
  n: Choice,
  source?: CardInstanceId,
) {
  return n.branches.flatMap((branch, i) =>
    !n.onlyAvailable || entryAvailable(s, seat, branch[0], source) ? [i] : [],
  );
}

// Preserve legacy recover-discard choices (both offered if either is viable),
// while opt-in choices filter every branch at declaration and resolution.
export function entryChoiceAllowed(
  s: MatchState,
  seat: SeatId,
  first: EffectNode | undefined,
  source?: CardInstanceId,
) {
  if (first?.kind === "inspect_discard_opponent_hand")
    return entryAvailable(s, seat, first, source);
  if (first?.kind !== "choose_one") return true;
  if (first.onlyAvailable) return availableChoiceBranches(s, seat, first, source).length > 0;
  return !first.branches.every((branch) => {
    const recover = branch[0];
    return (
      recover?.kind === "recover_discard" &&
      !s.players[seat].discard.some((card) => recoverMatch(s, card, recover, source))
    );
  });
}
