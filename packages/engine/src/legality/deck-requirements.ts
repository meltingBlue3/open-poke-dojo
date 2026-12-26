import {
  other,
  costFree,
  mandatoryCost,
  isHandCost,
  type CardDefinition,
  type SeatId,
} from "../domain/content.js";
import type { EffectNode } from "../resolution/frame.js";
import type { Position } from "../state/model.js";
import { readView } from "../behaviors/view.js";
import { getCardBehavior } from "../behaviors/registry.js";
import type { CardInstanceId } from "../domain/identity.js";
import { matchesCardPredicate } from "../domain/predicate.js";
import { queryEffectiveBenchLimit } from "../modifiers/index.js";
import { entryChoiceAllowed } from "../choices/branch-availability.js";
import { deckEnergyAvailable } from "../choices/deck-energy.js";
import {
  matchesFilter,
  additionalDiscardChoices,
  benchMatches,
  evolutionFromDeckEligible,
  canEffectAttachEnergy,
  movableBasicEnergy,
  returnEligible,
  fieldCards,
} from "../choices/filters.js";
import { boardTraitCount, board, definition, pokemon, remainingPrizes } from "../state/queries.js";

type Trainer = Extract<CardDefinition, { category: "trainer" }>;
type Sizes = { hand: number; deck: number };
type Draw = Extract<EffectNode, { kind: "draw_cards" }>;

function drawAvailable(s: Position, seat: SeatId, sizes: Sizes, count: Draw["count"]) {
  if (typeof count === "object" && "untilHand" in count) return sizes.hand < count.untilHand;
  if (typeof count === "object" && "untilOwnTrait" in count)
    return sizes.hand < boardTraitCount(s, seat, count.untilOwnTrait);
  return true;
}

// Declaration checks use public zone sizes only. An unconditional return preceding
// a draw changes which sizes that draw must test; an optional return promises nothing.
export function meetsDeckRequirements(s: Position, actor: SeatId, nodes: readonly EffectNode[]) {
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
    if (node.kind === "look_top" && node.side === "opponent") return zones[other(actor)].deck > 0;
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

export function behaviorAvailable(
  s: Position,
  seat: SeatId,
  n: EffectNode | undefined,
  source?: CardInstanceId,
) {
  if (n?.kind !== "behavior") return true;
  const view = readView({ s, params: n.params });
  return (
    getCardBehavior(n.id, s.behaviors).canExecuteEffect?.(view.s, seat, source, view.params) ?? true
  );
}
export function canPay(
  s: Position,
  seat: SeatId,
  nodes: EffectNode[],
  remaining: number,
  ...excluded: string[]
) {
  if (mandatoryCost(nodes) > remaining) return false;
  const hand = s.players[seat].hand
    .filter((id) => !excluded.includes(id))
    .map((id) => definition(s, id));
  for (const n of nodes) {
    if (
      isHandCost(n) &&
      n.predicate &&
      hand.filter((card) => matchesCardPredicate(card, n.predicate!)).length < n.count
    )
      return false;
  }
  return (["energy", "fire_energy", "item"] as const).every((filter) => {
    const due = nodes.reduce(
      (total, n) =>
        total +
        (isHandCost(n) &&
        (n.filter === filter || (filter === "energy" && n.filter === "fire_energy"))
          ? n.count
          : 0),
      0,
    );
    return (
      !due ||
      hand.filter((card) => matchesFilter(card, filter, s.config.rules.toolsAreItems)).length >= due
    );
  });
}
export function meetsRequirements(
  s: Position,
  seat: SeatId,
  d: Trainer,
  remaining: number,
  source?: CardInstanceId,
) {
  const p = s.players[seat],
    opponent = s.players[other(seat)],
    room = p.bench.length < queryEffectiveBenchLimit(s, seat);
  if (!trainerMetRequirements(s, seat, d)) return false;
  const additional = d.effect[0]?.kind === "additional_discard" ? d.effect[0] : undefined;
  if (additional && !additionalDiscardChoices(s, seat, additional, remaining, source).length)
    return false;
  const first = additional ? additional.unpaid[0] : d.effect.find(costFree);
  if (
    !entryChoiceAllowed(s, seat, first, source) ||
    !behaviorAvailable(s, seat, first, source) ||
    !trainerTargets(s, seat, first, source)
  )
    return false;
  if (
    !room &&
    d.effect.some(
      (n) => n.kind === "search_deck" && (n.filter === "bench_basic" || n.filter === "bench_named"),
    )
  )
    return false;
  return !!{
    deck: p.deck.length,
    hand_or_deck: p.deck.length || remaining,
    deck_or_stadium: p.deck.length || s.stadium,
    either_hand: remaining || opponent.hand.length,
    bench: p.bench.length,
    opponent_bench: opponent.bench.length,
    either_bench: p.bench.length || opponent.bench.length,
    none: true,
  }[d.requires];
}

function trainerMetRequirements(s: Position, seat: SeatId, d: Trainer) {
  const p = s.players[seat],
    opponent = s.players[other(seat)];
  if (d.requiresMoreRemainingPrizes && remainingPrizes(p) <= remainingPrizes(opponent))
    return false;
  if (p.lostZone.length < (d.minLostZone ?? 0)) return false;
  if (d.firstTurnOnly && p.personalTurns !== 1) return false;
  if (d.maxOpponentPrizes !== undefined && remainingPrizes(opponent) > d.maxOpponentPrizes)
    return false;
  return true;
}
function trainerSwitch(
  s: Position,
  seat: SeatId,
  n: Extract<EffectNode, { kind: "switch_active" }>,
) {
  const p = s.players[seat];
  return (
    (!(n.benchTraits || n.benchPredicate) ||
      s.players[n.side === "self" ? seat : other(seat)].bench.some((host) =>
        benchMatches(s, host, n),
      )) &&
    (!n.basicOnly || (pokemon(s, p.active!).basic && p.bench.length > 0))
  );
}
function trainerTargets(
  s: Position,
  seat: SeatId,
  n: EffectNode | undefined,
  source?: CardInstanceId,
) {
  const p = s.players[seat],
    hosts = board(p);
  switch (n?.kind) {
    case "return_hand_card":
      return (
        p.hand.filter((id) => id !== source && matchesFilter(definition(s, id), n.filter)).length >=
        n.count
      );
    case "evolve_from_deck":
      return p.deck.length > 0 && hosts.some((host) => evolutionFromDeckEligible(s, seat, host, n));
    case "attach_deck_energy":
      return deckEnergyAvailable(s, seat, n);
    case "attach_effect_energy":
      return canEffectAttachEnergy(s, seat, n, source);
    case "move_basic_energy":
      return movableBasicEnergy(s, seat, n.attribute).length > 0;
    case "switch_active":
      return trainerSwitch(s, seat, n);
    case "return_pokemon":
      return hosts.some((host) => returnEligible(s, host, n, source));
    case "exchange_prize":
      return remainingPrizes(p) > 0;
    case "remove_field_card":
      return fieldCards(s, n, seat).length > 0;
    default:
      return true;
  }
}
