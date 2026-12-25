import { MutationCore } from "./core.js";
import { canBenchBasic, other, type SeatId } from "../../domain/content.js";
import type { CardInstanceId } from "../../domain/identity.js";
import { shuffle } from "../../random/index.js";
import type { InPlayEntityRecord } from "../../state/model.js";
import type { EffectNode } from "../../resolution/frame.js";
import { definition } from "../../state/queries.js";
import { discardBenchMatch } from "../../choices/filters.js";
import { destination as replaceDiscard } from "../../triggers/replacement.js";
import { queryEffectiveBenchLimit } from "../../modifiers/index.js";

export abstract class ZoneMutation extends MutationCore {
  abstract placeOnBench(seat: SeatId, card: CardInstanceId): void;
  draw(seat: SeatId, source: "opening" | "bonus" | "T1" | "effect", count: number) {
    const p = this.s.players[seat];
    for (const card of p.deck.splice(0, count)) {
      p.hand.push(card);
      this.s.events.push({ type: "draw", seat, source, card });
    }
  }

  deal(seat: SeatId, mode: "initial" | "single" | "mutual") {
    const s = this.s,
      p = s.players[seat];
    if (mode !== "initial") {
      s.events.push({
        type: "mulligan",
        seat,
        mutual: mode === "mutual",
        prints: p.hand.map((id) => s.instances[id]!.printId),
      });
      if (mode === "single") s.players[other(seat)].mulliganBonusMax++;
    }
    const cards = [...p.hand, ...p.deck];
    s.random = shuffle(s.random, "shuffle-" + seat, cards.length);
    p.deck = (s.random.records.at(-1)!.result as number[]).map((i) => cards[i]!);
    p.hand = [];
    p.deckEpoch++;
    p.epoch++;
    this.draw(seat, "opening", 7);
  }

  discard(cards: CardInstanceId[], cost = false, lost = false, seat = this.effectSeat) {
    const s = this.s,
      p = s.players[seat];
    if (cost) for (const frame of s.stack) frame.costCommitted = true;
    if (!cards.length) return;
    p.hand = p.hand.filter((x) => !cards.includes(x));
    p.epoch++;
    this.send(cards, undefined, true, lost);
  }

  send(cards: CardInstanceId[], host?: InPlayEntityRecord, fromHand = false, lost = false) {
    const s = this.s;
    if (!cards.length) return;
    const seat = s.instances[cards[0]!]!.owner,
      p = s.players[seat];
    const disc: CardInstanceId[] = [],
      zone: CardInstanceId[] = [];
    for (const card of cards) {
      const dest = lost ? "lost_zone" : replaceDiscard(s, card, host);
      if (dest === "hand") {
        p.hand.push(card);
        s.events.push({ type: "returned", seat, card });
      } else (dest === "discard" ? disc : zone).push(card);
    }
    for (const [target, type, moved] of [
      ["discard", "cardsDiscarded", disc],
      ["lostZone", "cardsLost", zone],
    ] as const) {
      if (!moved.length) continue;
      p[target].push(...moved);
      s.events.push({
        type,
        seat,
        cards: moved,
        ...(fromHand && (target === "discard" || !disc.length) ? { fromHand: true } : {}),
      });
    }
  }

  reveal(cards: CardInstanceId[]) {
    if (cards.length) this.s.events.push({ type: "cardsRevealed", seat: this.effectSeat, cards });
  }

  take(
    cards: CardInstanceId[],
    step: Extract<EffectNode, { kind: "search_deck" | "bench_from_discard" }>,
    seat = this.effectSeat,
  ) {
    const p = this.s.players[seat];
    const from = step.kind === "bench_from_discard" ? "discard" : "deck";
    const bench =
      step.kind === "bench_from_discard" ||
      step.filter === "bench_basic" ||
      step.filter === "bench_named";
    if (
      bench &&
      (cards.length + p.bench.length > queryEffectiveBenchLimit(this.s, seat) ||
        cards.some((id) => {
          const d = definition(this.s, id);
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
    p[from] = p[from].filter((id) => !cards.includes(id));
    if (bench) {
      for (const id of cards) this.placeOnBench(seat, id);
      return;
    }
    if (step.kind === "search_deck" && step.destination === "deck_top") {
      this.shuffleDeck(seat);
      p.deck.unshift(...cards);
    } else p.hand.push(...cards);
  }

  takeFromTop(cards: CardInstanceId[], step: Extract<EffectNode, { kind: "look_top" }>) {
    const p = this.s.players[this.effectSeat];
    const viewed = p.deck.splice(0, step.count);
    if (cards.some((card) => !viewed.includes(card))) throw Error("card outside viewed portion");
    if (step.discardAndDraw && !cards.length) {
      this.send(viewed);
      this.draw(this.effectSeat, "effect", 1);
      return;
    }
    if (step.filter || step.predicate) this.reveal(cards);
    p.hand.push(...cards);
    const remainder = viewed.filter((id) => !cards.includes(id));
    if (step.remainderDestination === "lost_zone") this.send(remainder, undefined, false, true);
    else if (step.remainderDestination === "discard") this.send(remainder);
    else if (step.remainderDestination === "deck_shuffle") {
      p.deck.unshift(...remainder);
      this.shuffleDeck();
    } else if ((step.filter || step.predicate) && !step.remainderDestination) {
      // Legacy filtered looks have a separate shuffle step.
      p.deck.unshift(...remainder);
    } else p.deck.push(...remainder);
  }

  reorderDeckTop(seat: SeatId, order: number[]) {
    const p = this.s.players[seat];
    const cards = p.deck.slice(0, order.length);
    if (
      cards.length !== order.length ||
      new Set(order).size !== order.length ||
      [...order].some((i) => !Number.isSafeInteger(i) || i < 0 || i >= cards.length)
    )
      throw Error("invalid deck top order");
    p.deck.splice(0, order.length, ...order.map((i) => cards[i]!));
    p.deckEpoch++;
    this.s.events.push({ type: "deckTopReordered", seat });
  }

  takeRemainingTop(count: number) {
    const p = this.s.players[this.effectSeat];
    const cards = p.deck.splice(0, count);
    p.hand.push(...cards);
    return cards.length;
  }

  recover(cards: CardInstanceId[], destination: "hand" | "deck" | "deck_top") {
    const p = this.s.players[this.effectSeat];
    p.discard = p.discard.filter((id) => !cards.includes(id));
    if (destination === "deck_top") {
      p.deck.unshift(...cards);
    } else p[destination].push(...cards);
  }

  returnHand(seat: SeatId, destination: "bottom" | "deck") {
    const s = this.s,
      p = s.players[seat],
      cards = p.hand.splice(0);
    if (destination === "deck") {
      p.deck.push(...cards);
      this.shuffleDeck(seat);
      // A nonempty deck can be shuffled even if the hand was empty.
      return cards.length || Number(p.deck.length > 0);
    }
    if (!cards.length) return 0;
    s.random = shuffle(s.random, "shuffle-hand-" + seat, cards.length);
    const order = s.random.records.at(-1)!.result as number[];
    p.deck.push(...order.map((i) => cards[i]!));
    p.epoch++;
    return cards.length;
  }

  returnCardsToDeck(cards: CardInstanceId[]) {
    const p = this.s.players[this.effectSeat];
    this.reveal(cards);
    p.hand = p.hand.filter((c) => !cards.includes(c));
    p.deck.push(...cards);
    if (cards.length) {
      p.epoch++;
      this.s.events.push({ type: "handCardsReturned", seat: this.effectSeat, cards });
    }
  }

  shuffleDeck(seat = this.effectSeat) {
    const s = this.s,
      p = s.players[seat];
    s.random = shuffle(s.random, "shuffle-" + seat, p.deck.length);
    p.deck = (s.random.records.at(-1)!.result as number[]).map((i) => p.deck[i]!);
    p.epoch++;
    p.deckEpoch++;
    s.events.push({ type: "deckShuffled", seat });
  }

  putHandCardBottom(seat: SeatId, card: CardInstanceId) {
    const p = this.s.players[seat],
      index = p.hand.indexOf(card);
    if (index < 0) throw Error("card not in hand");
    p.deck.push(...p.hand.splice(index, 1));
    p.epoch++;
    this.s.events.push({ type: "handCardBottom", seat });
  }

  swapPrizeWithDeckTop(seat: SeatId, slot: number) {
    const p = this.s.players[seat],
      prize = p.prizes[slot];
    if (!prize?.card || prize.faceUp || !p.deck.length) throw Error("invalid blind Prize exchange");
    const old = prize.card,
      incoming = p.deck[0]!;
    [prize.card, p.deck[0]] = [incoming, old];
    p.deckEpoch++;
    this.s.events.push({ type: "prizeDeckTopSwapped", seat, slot, old, incoming });
  }

  swapHandDeckTop(card: CardInstanceId) {
    const p = this.s.players[this.effectSeat];
    const index = p.hand.indexOf(card);
    if (index < 0 || !p.deck.length) throw Error("invalid top exchange");
    [p.deck[0], p.hand[index]] = [card, p.deck[0]!];
    p.epoch++;
    this.s.events.push({ type: "handDeckTopSwapped", seat: this.effectSeat });
  }

  resolveInspectedHand(cards: CardInstanceId[], bench: boolean) {
    const s = this.s,
      seat = other(this.effectSeat),
      p = s.players[seat];
    this.inspectRivalHand();
    const moving = bench
      ? cards
      : p.hand.filter((id) => {
          const d = definition(s, id);
          return d.category === "trainer" && d.subtype === "supporter";
        });
    if (!moving.length) return 0;
    p.hand = p.hand.filter((id) => !moving.includes(id));
    p.epoch++;
    if (bench) {
      s.events.push({ type: "handCardsBenched", seat, cards: moving });
      // Effect placement is not a play by the hand's owner and must not trigger their on-play abilities.
      for (const id of moving) this.placeOnBench(seat, id);
    } else this.send(moving, undefined, true);
    return moving.length;
  }

  inspectRivalHand(seat = this.effectSeat) {
    const s = this.s;
    s.events.push({
      type: "cardsInspected",
      seat,
      cards: [...s.players[other(seat)].hand],
    });
  }

  selectBlindHandCard(index: number, count: number) {
    const f = this.s.stack.at(-1)!;
    const selected =
      f.stepState?.kind === "shuffle_opponent_hand_cards" ? f.stepState.blindSelected : undefined;
    const indices = [...(selected ?? []), index];
    if (indices.length < Math.min(count, this.s.players[other(this.effectSeat)].hand.length)) {
      f.stepState = { kind: "shuffle_opponent_hand_cards", blindSelected: indices };
      return;
    }
    delete f.stepState;
    this.inspectOpponentCards(indices);
  }

  inspectOpponentCards(indices: number[], single = false) {
    const s = this.s,
      hand = s.players[other(this.effectSeat)].hand;
    // A face-down position must not identify a known card just put into the hand.
    s.random = shuffle(s.random, "blind-hand-choice", hand.length);
    const positions = s.random.records.at(-1)!.result as number[];
    const cards = indices.map((i) => hand[positions[i]!]!);
    s.stack.at(-1)!.stepState = single
      ? { kind: "shuffle_opponent_hand_card", inspected: cards[0]! }
      : { kind: "shuffle_opponent_hand_cards", inspectedCards: cards };
  }

  shuffleInspectedCards(single = false) {
    const s = this.s,
      seat = other(this.effectSeat),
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
    p.hand = p.hand.filter((id) => !cards.includes(id));
    p.deck.push(...cards);
    delete f.stepState;
    this.shuffleDeck(seat);
    return cards.length;
  }

  inspectOpponent(index: number) {
    this.inspectOpponentCards([index], true);
  }
}
