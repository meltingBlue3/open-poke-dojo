import { other, type SeatId, canBenchBasic } from "../../domain/content.js";
import type { CardInstanceId } from "../../domain/identity.js";
import type { EffectNode } from "../../resolution/frame.js";
import { definition } from "../../state/queries.js";
import { moveCards, takeForPlay, shuffleDeck } from "./movement.js";
import { discardBenchMatch } from "../../choices/filters.js";
import { queryEffectiveBenchLimit } from "../../modifiers/index.js";
import { type EngineTx, effectSeat, emit, roll } from "./core.js";
import { placeOnBench } from "./position.js";

export { moveCards, shuffleDeck };

export function discardTop(tx: EngineTx, seat: SeatId, count: number) {
  const cards = tx.s.players[seat].deck.slice(0, count);
  moveCards(tx, { seat, from: "deck", to: "discard", cards });
  return cards.length;
}

export function discardTopEnergyCount(tx: EngineTx, count: number) {
  const s = tx.s,
    p = s.players[s.current],
    cards = p.deck.slice(0, count);
  moveCards(tx, { seat: s.current, from: "deck", to: "discard", cards });
  return cards.filter((id) => p.discard.includes(id) && definition(s, id).category === "energy")
    .length;
}

export function draw(
  tx: EngineTx,
  seat: SeatId,
  source: "opening" | "bonus" | "T1" | "effect",
  count: number,
) {
  const cards = tx.s.players[seat].deck.slice(0, count);
  moveCards(tx, { seat, from: "deck", to: "hand", cards });
  for (const card of cards) emit(tx, { type: "draw", seat, source, card });
}

export function deal(tx: EngineTx, seat: SeatId, mode: "initial" | "single" | "mutual") {
  const s = tx.s,
    p = s.players[seat];
  if (mode !== "initial") {
    emit(tx, {
      type: "mulligan",
      seat,
      mutual: mode === "mutual",
      prints: p.hand.map((id) => s.instances[id]!.printId),
    });
    if (mode === "single") s.players[other(seat)].mulliganBonusMax++;
  }
  moveCards(tx, {
    seat,
    from: "hand",
    to: "deck",
    cards: p.hand,
    position: "shuffle",
    cause: "opening",
  });
  draw(tx, seat, "opening", 7);
}

export function discard(
  tx: EngineTx,
  cards: CardInstanceId[],
  cost = false,
  lost = false,
  seat = effectSeat(tx),
) {
  moveCards(tx, {
    seat,
    cards,
    from: "hand",
    to: lost ? "lost_zone" : "discard",
    ...(cost ? { cause: "cost" } : {}),
  });
}

export function reveal(tx: EngineTx, cards: CardInstanceId[]) {
  if (cards.length) emit(tx, { type: "cardsRevealed", seat: effectSeat(tx), cards });
}

export function take(
  tx: EngineTx,
  cards: CardInstanceId[],
  step: Extract<EffectNode, { kind: "search_deck" | "bench_from_discard" }>,
  seat = effectSeat(tx),
) {
  const p = tx.s.players[seat];
  const from = step.kind === "bench_from_discard" ? "discard" : "deck";
  const bench =
    step.kind === "bench_from_discard" ||
    step.filter === "bench_basic" ||
    step.filter === "bench_named";
  if (
    bench &&
    (cards.length + p.bench.length > queryEffectiveBenchLimit(tx.s, seat) ||
      cards.some((id) => {
        const d = definition(tx.s, id);
        return (
          !p[from].includes(id) ||
          (step.kind === "search_deck" && step.filter === "bench_named"
            ? d.category !== "pokemon" || d.name !== step.name || d.stage === "vunion"
            : step.kind === "bench_from_discard"
              ? !discardBenchMatch(d, step)
              : !canBenchBasic(d))
        );
      }))
  )
    throw Error("invalid direct placement");
  if (bench) {
    takeForPlay(tx, seat, from, cards);
    for (const id of cards) placeOnBench(tx, seat, id);
  } else if (step.kind === "search_deck" && step.destination === "deck_top") {
    moveCards(tx, { seat, from, cards, to: "deck", position: "shuffle_then_top" });
  } else moveCards(tx, { seat, from, cards, to: "hand" });
}

export function takeFromTop(
  tx: EngineTx,
  cards: CardInstanceId[],
  step: Extract<EffectNode, { kind: "look_top" }>,
) {
  const seat = effectSeat(tx);
  const viewed = tx.s.players[seat].deck.slice(0, step.count);
  if (cards.some((card) => !viewed.includes(card))) throw Error("card outside viewed portion");
  if (step.discardAndDraw && !cards.length) {
    moveCards(tx, { seat, from: "deck", to: "discard", cards: viewed });
    draw(tx, seat, "effect", 1);
    return;
  }
  const filtered = !!(step.filter || step.predicate);
  moveCards(tx, { seat, from: "deck", to: "hand", cards, reveal: filtered ? "public" : "none" });
  // Removing only the chosen cards leaves the rest on top in their original order.
  const remainder = viewed.filter((id) => !cards.includes(id));
  const to = step.remainderDestination;
  if (to === "lost_zone" || to === "discard")
    moveCards(tx, { seat, from: "deck", to, cards: remainder });
  else if (to === "deck_shuffle") shuffleDeck(tx);
  else if (to || !filtered)
    moveCards(tx, { seat, from: "deck", to: "deck", cards: remainder, position: "bottom" });
}

export function reorderDeckTop(tx: EngineTx, seat: SeatId, order: number[]) {
  const p = tx.s.players[seat];
  const cards = p.deck.slice(0, order.length);
  if (
    cards.length !== order.length ||
    new Set(order).size !== order.length ||
    [...order].some((i) => !Number.isSafeInteger(i) || i < 0 || i >= cards.length)
  )
    throw Error("invalid deck top order");
  moveCards(tx, {
    seat,
    from: "deck",
    to: "deck",
    cards: order.map((i) => cards[i]!),
    position: "top",
  });
  emit(tx, { type: "deckTopReordered", seat });
}

export function takeRemainingTop(tx: EngineTx, count: number) {
  const seat = effectSeat(tx);
  const cards = tx.s.players[seat].deck.slice(0, count);
  moveCards(tx, { seat, from: "deck", to: "hand", cards });
  return cards.length;
}

export function recover(
  tx: EngineTx,
  cards: CardInstanceId[],
  destination: "hand" | "deck" | "deck_top",
) {
  const seat = effectSeat(tx);
  if (destination === "deck_top")
    moveCards(tx, { seat, from: "discard", to: "deck", position: "top", cards });
  else moveCards(tx, { seat, from: "discard", to: destination, cards });
}

export function returnHand(tx: EngineTx, seat: SeatId, destination: "bottom" | "deck") {
  const p = tx.s.players[seat],
    cards = p.hand;
  if (destination === "deck") {
    moveCards(tx, { seat, from: "hand", to: "deck", cards, position: "shuffle" });
    // A nonempty deck can be shuffled even if the hand was empty.
    return cards.length || Number(p.deck.length > 0);
  }
  if (!cards.length) return 0;
  const order = roll(tx, "shuffle-hand-" + seat, cards.length);
  moveCards(tx, {
    seat,
    from: "hand",
    to: "deck",
    position: "bottom",
    cards: order.map((i) => cards[i]!),
  });
  return cards.length;
}

export function returnCardsToDeck(tx: EngineTx, cards: CardInstanceId[]) {
  const seat = effectSeat(tx);
  moveCards(tx, { seat, from: "hand", to: "deck", cards, reveal: "public" });
  if (cards.length) emit(tx, { type: "handCardsReturned", seat, cards });
}

export function putHandCardBottom(tx: EngineTx, seat: SeatId, card: CardInstanceId) {
  moveCards(tx, { seat, from: "hand", to: "deck", cards: [card], position: "bottom" });
  emit(tx, { type: "handCardBottom", seat });
}

export function swapPrizeWithDeckTop(tx: EngineTx, seat: SeatId, slot: number) {
  const p = tx.s.players[seat],
    prize = p.prizes[slot];
  if (!prize?.card || prize.faceUp || !p.deck.length) throw Error("invalid blind Prize exchange");
  const old = prize.card,
    incoming = p.deck[0]!;
  moveCards(tx, { seat, from: { prize: slot }, to: "deck", cards: [old], position: "top" });
  moveCards(tx, { seat, from: "deck", to: "prize", slot, cards: [incoming] });
  emit(tx, { type: "prizeDeckTopSwapped", seat, slot, old, incoming });
}

export function swapHandDeckTop(tx: EngineTx, card: CardInstanceId) {
  const p = tx.s.players[effectSeat(tx)];
  const index = p.hand.indexOf(card);
  if (index < 0 || !p.deck.length) throw Error("invalid top exchange");
  const seat = effectSeat(tx),
    incoming = p.deck[0]!;
  moveCards(tx, { seat, from: "hand", to: "deck", position: "top", cards: [card] });
  moveCards(tx, { seat, from: "deck", to: "hand", position: index, cards: [incoming] });
  emit(tx, { type: "handDeckTopSwapped", seat: effectSeat(tx) });
}

export function resolveInspectedHand(tx: EngineTx, cards: CardInstanceId[], bench: boolean) {
  const s = tx.s,
    seat = other(effectSeat(tx)),
    p = s.players[seat];
  inspectRivalHand(tx);
  const moving = bench
    ? cards
    : p.hand.filter((id) => {
        const d = definition(s, id);
        return d.category === "trainer" && d.subtype === "supporter";
      });
  if (!moving.length) return 0;
  if (bench) {
    takeForPlay(tx, seat, "hand", moving);
    emit(tx, { type: "handCardsBenched", seat, cards: moving });
    // Effect placement is not a play by the hand's owner and must not trigger their on-play abilities.
    for (const id of moving) placeOnBench(tx, seat, id);
  } else moveCards(tx, { seat, from: "hand", to: "discard", cards: moving });
  return moving.length;
}

export function inspectRivalHand(tx: EngineTx, seat = effectSeat(tx)) {
  const s = tx.s;
  emit(tx, {
    type: "cardsInspected",
    seat,
    cards: [...s.players[other(seat)].hand],
  });
}

export function selectBlindHandCard(tx: EngineTx, index: number, count: number) {
  const f = tx.s.stack.at(-1)!;
  const selected =
    f.stepState?.kind === "shuffle_opponent_hand_cards" ? f.stepState.blindSelected : undefined;
  const indices = [...(selected ?? []), index];
  if (indices.length < Math.min(count, tx.s.players[other(effectSeat(tx))].hand.length)) {
    f.stepState = { kind: "shuffle_opponent_hand_cards", blindSelected: indices };
    return;
  }
  delete f.stepState;
  inspectOpponentCards(tx, indices);
}

export function inspectOpponentCards(tx: EngineTx, indices: number[], single = false) {
  const s = tx.s,
    hand = s.players[other(effectSeat(tx))].hand;
  // A face-down position must not identify a known card just put into the hand.
  const positions = roll(tx, "blind-hand-choice", hand.length);
  const cards = indices.map((i) => hand[positions[i]!]!);
  s.stack.at(-1)!.stepState = single
    ? { kind: "shuffle_opponent_hand_card", inspected: cards[0]! }
    : { kind: "shuffle_opponent_hand_cards", inspectedCards: cards };
}

export function shuffleInspectedCards(tx: EngineTx, single = false) {
  const s = tx.s,
    seat = other(effectSeat(tx)),
    p = s.players[seat],
    f = s.stack.at(-1)!;
  const plan = f.stepState;
  const cards = single
    ? plan?.kind === "shuffle_opponent_hand_card"
      ? [plan.inspected]
      : undefined
    : plan?.kind === "shuffle_opponent_hand_cards"
      ? plan.inspectedCards
      : undefined;
  if (!cards) throw Error(single ? "missing inspected card" : "missing inspected cards");
  if (cards.some((id) => !p.hand.includes(id))) throw Error("inspected card left hand");
  moveCards(tx, { seat, from: "hand", to: "deck", cards, position: "shuffle" });
  delete f.stepState;
  return cards.length;
}

export function inspectOpponent(tx: EngineTx, index: number) {
  inspectOpponentCards(tx, [index], true);
}
