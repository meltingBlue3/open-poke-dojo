import type { DiscardDestination } from "../../behaviors/hooks.js";
import { canLeaveDiscard } from "../../modifiers/protection.js";
import { Unresolved } from "../../domain/unresolved.js";
import type { SeatId } from "../../domain/content.js";
import type { CardInstanceId } from "../../domain/identity.js";
import type { InPlayEntityRecord, Position, ResolutionStagingRecord } from "../../state/model.js";
import { board, definition } from "../../state/queries.js";
import { readView } from "../../behaviors/view.js";
import { destination as replaceDiscard } from "../../triggers/replacement.js";
import { type EngineTx, effectSeat, emit, roll } from "./core.js";

type Pile = "deck" | "hand" | "discard" | "lost_zone";
type Source =
  | Pile
  | "staging"
  | "stadium"
  | { prize: number }
  | { attachments: InPlayEntityRecord }
  | { form: InPlayEntityRecord }
  | { entity: InPlayEntityRecord };

type Destination =
  | { to: "hand"; position?: number }
  | {
      to: "deck";
      position?: "top" | "bottom" | "shuffle" | "shuffle_bottom" | "shuffle_then_top" | number;
    }
  | { to: "discard" | "lost_zone" }
  | { to: "prizes" }
  | { to: "prize"; slot: number }
  | { to: "staging"; entry: Omit<ResolutionStagingRecord, "card" | "owner">; first?: boolean };

type CardMove = Destination & {
  seat: SeatId;
  from: Source;
  cards: readonly CardInstanceId[];
  reveal?: "public" | "actor" | "owner" | "none";
  cause?: "play" | "cost" | "opening" | "knockout";
};

function assertSelection(available: readonly CardInstanceId[], cards: readonly CardInstanceId[]) {
  if (cards.some((card) => !available.includes(card))) throw Error("card left its source zone");
}

function removeFromBoard(
  s: Position,
  seat: SeatId,
  from: Exclude<Source, string | { prize: number }>,
  cards: readonly CardInstanceId[],
) {
  const p = s.players[seat];
  const host = "attachments" in from ? from.attachments : "form" in from ? from.form : from.entity;
  if (!board(p).includes(host)) throw Error("host left play");
  if ("attachments" in from) {
    assertSelection(
      host.attachments.map((a) => a.card),
      cards,
    );
    host.attachments = host.attachments.filter((a) => !cards.includes(a.card));
    return;
  }
  if ("form" in from) {
    const layer = host.layers.at(-1)!;
    if (host.layers.length < 2 || cards.length !== layer.cards.length)
      throw Error("invalid top form");
    assertSelection(layer.cards, cards);
    host.layers.pop();
    return;
  }
  const all = entityCards(host);
  if (cards.length !== all.length) throw Error("incomplete entity removal");
  assertSelection(all, cards);
  if (p.active === host) p.active = null;
  else p.bench.splice(p.bench.indexOf(host), 1);
}

export function entityCards(host: InPlayEntityRecord) {
  return [...host.layers.flatMap((layer) => layer.cards), ...host.attachments.map((a) => a.card)];
}

/** Validate the whole selection before taking any card, including hand costs and batches. */
function withdraw(
  tx: EngineTx,
  seat: SeatId,
  from: Source,
  cards: readonly CardInstanceId[],
  shuffle = false,
  to: DiscardDestination = "play",
) {
  const { s } = tx;
  const p = s.players[seat];
  if (new Set(cards).size !== cards.length || cards.some((id) => s.instances[id]?.owner !== seat))
    throw Error("duplicate or foreign card");
  if (from === "discard" && cards.some((card) => !canLeaveDiscard(s, card, to, tx.directSource)))
    throw new Unresolved("blocked discard move");
  if (typeof from !== "string") {
    if ("prize" in from) {
      const slot = p.prizes[from.prize];
      if (!slot || cards.length !== 1 || slot.card !== cards[0])
        throw Error("invalid prize source");
      slot.card = null;
      delete slot.faceUp;
    } else removeFromBoard(s, seat, from, cards);
  } else if (from === "staging") {
    assertSelection(
      s.staging.filter((x) => x.owner === seat).map((x) => x.card),
      cards,
    );
    s.staging = s.staging.filter((x) => !cards.includes(x.card));
  } else if (from === "stadium") {
    if (cards.length !== 1 || s.stadium?.card !== cards[0]) throw Error("stadium left play");
    s.stadium = null;
  } else {
    const key = from === "lost_zone" ? "lostZone" : from;
    const pile = p[key];
    assertSelection(pile, cards);
    p[key] = pile.filter((card) => !cards.includes(card));
    if (from === "hand" && !shuffle) p.epoch++;
  }
}

/** Board services own the receiving role, its modifiers and any immediate triggers. */
export function takeForPlay(
  tx: EngineTx,
  seat: SeatId,
  from:
    | "hand"
    | "deck"
    | "discard"
    | "staging"
    | { prize: number }
    | { attachments: InPlayEntityRecord },
  cards: readonly CardInstanceId[],
) {
  withdraw(tx, seat, from, cards);
}

export function shuffleDeck(tx: EngineTx, seat = effectSeat(tx)) {
  shuffle(tx, seat);
  emit(tx, { type: "deckShuffled", seat });
}

function shuffle(tx: EngineTx, seat: SeatId) {
  const p = tx.s.players[seat];
  p.deck = roll(tx, "shuffle-" + seat, p.deck.length).map((i) => p.deck[i]!);
  p.epoch++;
  p.deckEpoch++;
}

function insertDeck(tx: EngineTx, move: CardMove & { to: "deck" }) {
  const { seat, cards, position, from } = move;
  const p = tx.s.players[seat];
  if (position === "shuffle_bottom") {
    if (from !== "deck" || (move.reveal && move.reveal !== "none"))
      throw Error("invalid private shuffle");
    if (cards.length < 2) return void p.deck.push(...cards);
    for (const i of roll(tx, "shuffle-subset-" + seat, cards.length)) p.deck.push(cards[i]!);
    p.deckEpoch++;
    return emit(tx, { type: "deckSubsetShuffled", seat });
  }
  if (position === "shuffle_then_top") shuffleDeck(tx, seat);
  if (position === "top" || position === "shuffle_then_top" || move.cause === "opening")
    p.deck.unshift(...cards);
  else if (typeof position === "number") p.deck.splice(position, 0, ...cards);
  else p.deck.push(...cards);
  if (position === "shuffle") {
    if (move.cause === "opening") shuffle(tx, seat);
    else shuffleDeck(tx, seat);
  }
  // These are the three non-shuffle rotations in referenceEpochValid.
  if (
    position === "top" &&
    (from === "deck" || (typeof from === "object" && ("prize" in from || "attachments" in from)))
  )
    p.deckEpoch++;
}

function discardCards(tx: EngineTx, move: CardMove) {
  const { seat, from, cards } = move;
  const p = tx.s.players[seat];
  const host = typeof from === "object" && "attachments" in from ? from.attachments : undefined;
  const fromHand = from === "hand" && move.cause !== "play";
  const discarded: CardInstanceId[] = [],
    lost: CardInstanceId[] = [];
  for (const card of cards) {
    const dest =
      move.to === "lost_zone"
        ? "lost_zone"
        : replaceDiscard(tx.s, card, host, move.cause === "knockout");
    if (dest === "hand") {
      p.hand.push(card);
      emit(tx, { type: "returned", seat, card });
    } else (dest === "discard" ? discarded : lost).push(card);
  }
  for (const [target, type, moved] of [
    ["discard", "cardsDiscarded", discarded],
    ["lostZone", "cardsLost", lost],
  ] as const) {
    if (!moved.length) continue;
    p[target].push(...moved);
    emit(tx, {
      type,
      seat,
      cards: moved,
      ...(fromHand && (target === "discard" || !discarded.length) ? { fromHand: true } : {}),
    });
  }
}

function validateDestination(tx: EngineTx, move: CardMove) {
  const p = tx.s.players[move.seat];
  if (
    move.to === "prizes" &&
    (p.prizes.length || move.cards.length !== tx.s.config.rules.prizeCount)
  )
    throw Error("invalid prize placement");
  if (move.to === "prize" && (move.cards.length !== 1 || p.prizes[move.slot]?.card !== null))
    throw Error("invalid prize destination");
  if ((move.to === "hand" || move.to === "deck") && typeof move.position === "number") {
    const end = p[move.to].length - (move.from === move.to ? move.cards.length : 0);
    if (!Number.isSafeInteger(move.position) || move.position < 0 || move.position > end)
      throw Error("invalid insertion position");
  }
}

function revealMove(tx: EngineTx, { seat, reveal, cards }: CardMove) {
  if (!cards.length || !reveal || reveal === "none") return;
  if (reveal === "public") {
    emit(tx, { type: "cardsRevealed", seat: effectSeat(tx), cards: [...cards] });
    return;
  }
  const actor = tx.s.stack.at(-1)?.actor ?? tx.s.current;
  emit(tx, { type: "cardsInspected", seat: reveal === "owner" ? seat : actor, cards: [...cards] });
}

/** Ownership, identity and order travel together. Moves never change the printed identity. */
export function moveCards(tx: EngineTx, move: CardMove) {
  const { seat, cards, from, to } = move;
  const p = tx.s.players[seat];
  validateDestination(tx, move);
  const shuffle = move.to === "deck" && move.position === "shuffle";
  if (cards.length) withdraw(tx, seat, from, cards, shuffle, to);
  if (move.cause === "cost") for (const frame of tx.s.stack) frame.costCommitted = true;
  revealMove(tx, move);
  switch (to) {
    case "discard":
    case "lost_zone":
      discardCards(tx, move);
      break;
    case "deck":
      insertDeck(tx, move);
      break;
    case "hand":
      p.hand.splice(move.position ?? p.hand.length, 0, ...cards);
      break;
    case "prizes":
      p.prizes = cards.map((card, slot) => ({ card, slot }));
      break;
    case "prize":
      p.prizes[move.slot]!.card = cards[0]!;
      break;
    case "staging": {
      const entries = cards.map((card) => ({ ...move.entry, card, owner: seat }));
      if (move.first) tx.s.staging.unshift(...entries);
      else tx.s.staging.push(...entries);
    }
  }
}

export function holdPrizes(tx: EngineTx, restore: boolean) {
  const s = tx.s,
    seat = effectSeat(tx),
    p = s.players[seat];
  if (restore) {
    const reset = s.progress.reset;
    if (reset) {
      if (reset.seat !== seat || p.prizes.some((slot) => slot.card))
        throw new Unresolved("unsafe prize restoration");
      p.prizes = reset.cards.map((card, slot) => ({
        card,
        slot,
        ...(p.prizes[slot]?.faceUp ? { faceUp: true as const } : {}),
      }));
      delete s.progress.reset;
    }
  } else if (p.prizes.every((x) => x.card)) {
    s.progress.reset = { seat, cards: p.prizes.map((x) => x.card!) };
    for (const x of p.prizes) x.card = null;
  }
}

export function exchangeStaged(tx: EngineTx, slot: number, source: CardInstanceId) {
  const s = tx.s,
    seat = effectSeat(tx),
    frame = s.stack.at(-1);
  const staged = s.staging.find(
    (x) => x.card === source && x.purpose === "in_use_trainer" && x.frameId === frame?.frameId,
  );
  const node = frame?.nodes[frame.stepIndex];
  if (
    !staged ||
    !frame ||
    frame.sourceCards.length !== 1 ||
    frame.sourceCards[0] !== source ||
    frame.stepIndex !== frame.nodes.length - 1 ||
    node?.kind !== "behavior" ||
    node.params?.consumeSource !== true
  )
    throw new Unresolved("only the final step may consume a single staged item");
  const card = s.players[seat].prizes[slot]?.card;
  if (!card || !s.behaviors?.get(node.id)?.acceptsCard?.(readView(definition(s, card))))
    throw Error("invalid prize exchange target");
  moveCards(tx, { seat, from: { prize: slot }, to: "hand", cards: [card], reveal: "public" });
  moveCards(tx, { seat, from: "staging", to: "prize", slot, cards: [source] });
  shufflePrizes(tx, seat, { slot, source, card });
}

export function shufflePrizes(
  tx: EngineTx,
  seat: SeatId,
  exchange?: { slot: number; source: CardInstanceId; card: CardInstanceId },
) {
  const slots = tx.s.players[seat].prizes.filter((x) => x.card);
  if (!slots.length) return;
  const cards = slots.map((x) => x.card!);
  const randomIndex = tx.s.random.requests;
  const order = roll(tx, "shuffle-prizes-" + seat, slots.length);
  slots.forEach((x, i) => {
    delete x.faceUp;
    x.card = cards[order[i]!]!;
  });
  // The permutation and exchange slot are private verifier evidence.
  emit(tx, {
    type: "prizesShuffled",
    seat,
    slots: slots.map((x) => x.slot),
    randomIndex,
    ...(exchange ? { exchange } : {}),
  });
}

export function swapPrizes(tx: EngineTx, i: number, j: number) {
  const s = tx.s,
    seat = effectSeat(tx),
    p = s.players[seat];
  if (!p.prizes[i]?.card || !p.prizes[j]?.card) return;
  const a = p.prizes[i]!,
    b = p.prizes[j]!;
  emit(tx, { type: "cardsRevealed", seat, cards: [a.card!] });
  [a.card, b.card] = [b.card, a.card];
  const faceA = a.faceUp,
    faceB = b.faceUp;
  delete a.faceUp;
  delete b.faceUp;
  if (faceA) b.faceUp = true;
  if (faceB) a.faceUp = true;
  emit(tx, { type: "prizeSwap", seat, i, j });
}
