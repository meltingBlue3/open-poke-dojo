import { type SeatId, isBasic } from "../../domain/content.js";
import { definition, board, remainingPrizes } from "../../state/queries.js";
import { Unresolved, prizeOpportunity, dreamCandidates } from "../../modifiers/rules.js";
import { canAttachEnergy, queryEffectiveBenchLimit } from "../../modifiers/index.js";
import type { MatchResult } from "../../state/model.js";
import type { VictoryFacts } from "../../checkpoints/victory.js";
import { type EngineTx, setWindow, flip, effectSeat, request, emit, ask, roll } from "./core.js";
import { shuffleDeck, reveal } from "./zones.js";
import { moveCards, takeForPlay } from "./movement.js";
import { bind } from "./attachments.js";
import { placeOnBench } from "./position.js";

export function capPrizes(tx: EngineTx) {
  const s = tx.s;
  delete s.progress.attackPrizeBonus;
  const remaining = {
    A: remainingPrizes(s.players.A),
    B: remainingPrizes(s.players.B),
  };
  s.pendingPrizes = s.pendingPrizes.filter((due) => {
    if (remaining[due.seat] > 0) {
      remaining[due.seat]--;
      return true;
    }
    emit(tx, { type: "prizeCapped", seat: due.seat, knockoutId: due.knockoutId });
    return false;
  });
}

export function prize(tx: EngineTx, seat: SeatId, slot: number) {
  const s = tx.s,
    p = s.players[seat],
    item = p.prizes[slot]!,
    card = item.card!;
  s.progress.concealed = {
    seat,
    ...(s.progress.concealed?.faceUp ? { faceUp: s.progress.concealed.faceUp } : {}),
    slots: [...(s.progress.concealed?.slots ?? []), slot],
    handCount: s.progress.concealed?.handCount ?? p.hand.length,
  };
  if (item.faceUp) {
    const past = s.progress.concealed.faceUp ?? [];
    s.progress.concealed.faceUp = [...past, { slot, card }];
  }
  const { knockoutId, isBonus } = s.pendingPrizes.shift()!;
  if (isBonus) s.progress.bonusDepth = (s.progress.bonusDepth ?? 0) + 1;
  moveCards(tx, {
    seat,
    from: { prize: slot },
    to: "staging",
    cards: [card],
    first: !!s.progress.bonusDepth,
    entry: { slot, purpose: "prize_h_window", frameId: null, disposal: "hand" },
  });
  setWindow(tx, "H");

  emit(tx, { type: "prize", knockoutId, seat, slot, card });
}

export function prizeWindow(tx: EngineTx, index?: number, dream = false) {
  const s = tx.s;
  while (s.staging.length) {
    const child = !!s.progress.bonusDepth;
    const batch = child ? s.staging.slice(0, 1) : s.staging;
    const finishChild = () => {
      if (child && !--s.progress.bonusDepth!) delete s.progress.bonusDepth;
    };
    const seat = s.staging[0]!.owner,
      p = s.players[seat],
      room = p.bench.length < queryEffectiveBenchLimit(s, seat);
    if (dream) {
      resolveDreamPrize(tx, seat, room, index);
      finishChild();
      dream = false;
      index = undefined;
      continue;
    }
    if (index === undefined && room && batch.some((x) => prizeOpportunity(s, x.card))) {
      request(tx, { kind: "h" });
      return true;
    }
    const item = s.staging[index ? index - 1 : 0]!,
      effect = prizeOpportunity(s, item.card);
    if (!index || effect !== "dream") finishChild();
    if (!index || !effect || !room)
      moveCards(tx, { seat, from: "staging", to: "hand", cards: [item.card] });
    else if (effect === "dream") {
      s.staging.splice(index - 1, 1);
      s.staging.unshift(item);
      request(tx, { kind: "dream" });
      return true;
    } else {
      if (effect === "coin" && !p.prizes.some((x) => x.card))
        throw new Unresolved("bonus coin without prizes");
      delete s.progress.concealed;
      takeForPlay(tx, seat, "staging", [item.card]);
      placeOnBench(tx, seat, item.card);
      if ((effect === "bonus" || flip(tx, "bonus-prize")) && p.prizes.some((x) => x.card)) {
        const due = { seat, knockoutId: s.eventCursor };
        emit(tx, { type: "bonusPrize", ...due });
        s.pendingPrizes.unshift({ ...due, isBonus: true });
        capPrizes(tx);
        ask(tx, "prize", [seat]);
        return true;
      }
    }
    index = undefined;
  }
  delete s.progress.concealed;
  return false;
}

function resolveDreamPrize(tx: EngineTx, seat: SeatId, room: boolean, index?: number) {
  const s = tx.s;
  if (index && room) {
    const id = dreamCandidates(s, seat)[index - 1]!;
    takeForPlay(tx, seat, "deck", [id]);
    placeOnBench(tx, seat, id);
  }
  delete s.progress.concealed;
  shuffleDeck(tx, seat);
  moveCards(tx, { seat, from: "staging", to: "discard", cards: [s.staging[0]!.card] });
}

export function flipPrize(tx: EngineTx, slot: number) {
  const item = tx.s.players[effectSeat(tx)].prizes[slot]!;
  if (!item.card || item.faceUp) throw Error("expected a face-down prize");
  item.faceUp = true;
  emit(tx, { type: "prizeFaceUp", seat: effectSeat(tx), slot, card: item.card });
  reveal(tx, [item.card]);
  return item.card;
}

export function markBurstPrize(tx: EngineTx, slot: number) {
  const s = tx.s,
    p = s.players[effectSeat(tx)],
    item = p.prizes[slot]!,
    card = item.card!;
  if (!item.faceUp) emit(tx, { type: "prizeFaceUp", seat: effectSeat(tx), slot, card });
  item.faceUp = true;
  reveal(tx, [card]);
  const f = s.stack.at(-1)!;
  f.stepState = { kind: "discard_prize_attach_energy", burstPrize: card };
  if (board(p).some((host) => canAttachEnergy(s, host, definition(s, card), "discard")))
    return true;
  finishBurstPrize(tx);
  return false;
}

export function finishBurstPrize(tx: EngineTx, target?: number) {
  const s = tx.s,
    p = s.players[effectSeat(tx)],
    f = s.stack.at(-1)!;
  if (f.stepState?.kind !== "discard_prize_attach_energy") throw Error("missing burst prize");
  const card = f.stepState.burstPrize;
  delete f.stepState;
  const slot = p.prizes.find((x) => x.card === card)!;
  emit(tx, { type: "prizeDiscarded", seat: effectSeat(tx), slot: slot.slot, card });
  const from = { prize: slot.slot },
    seat = effectSeat(tx);
  if (target === undefined) moveCards(tx, { seat, from, to: "discard", cards: [card] });
  else {
    takeForPlay(tx, seat, from, [card]);
    bind(tx, card, board(p)[target]!, "prizes");
  }
}

export function exchangePrize(tx: EngineTx, index: number) {
  const s = tx.s,
    seat = effectSeat(tx),
    p = s.players[seat],
    frame = s.stack.at(-1)!;
  const slots = p.prizes.filter((x) => x.card);
  const staged = s.staging.find(
    (x) => x.purpose === "in_use_trainer" && x.frameId === frame.frameId,
  );
  if (!staged || frame.sourceCards.length !== 1 || frame.stepIndex !== frame.nodes.length - 1)
    throw new Unresolved("prize exchange requires a single staged source");
  const slot = slots[index],
    card = slot?.card;
  if (slot && card) {
    if (!isBasic(definition(s, card))) throw Error("invalid Prize selection");
    moveCards(tx, {
      seat,
      from: { prize: slot.slot },
      to: "hand",
      cards: [card],
      reveal: "public",
    });
    moveCards(tx, { seat, from: "staging", to: "prize", slot: slot.slot, cards: [staged.card] });
  }
  const cards = slots.map((x) => x.card!);
  const randomIndex = s.random.requests;
  const order = roll(tx, "shuffle-prizes-" + seat, slots.length);
  slots.forEach((x, i) => {
    delete x.faceUp;
    x.card = cards[order[i]!]!;
  });
  // Only the reveal above is public. The permutation and replacement slot are verifier evidence.
  emit(tx, {
    type: "prizesShuffled",
    seat,
    slots: slots.map((x) => x.slot),
    randomIndex,
    ...(slot && card ? { exchange: { slot: slot.slot, card, source: staged.card } } : {}),
  });
}

export function swapPrizes(tx: EngineTx, i: number, j: number) {
  const s = tx.s,
    seat = effectSeat(tx),
    p = s.players[seat];
  if (!p.prizes[i]?.card || !p.prizes[j]?.card) return;
  const a = p.prizes[i]!,
    b = p.prizes[j]!;
  reveal(tx, [a.card!]);
  [a.card, b.card] = [b.card, a.card];
  const faceA = a.faceUp,
    faceB = b.faceUp;
  delete a.faceUp;
  delete b.faceUp;
  if (faceA) b.faceUp = true;
  if (faceB) a.faceUp = true;
  emit(tx, { type: "prizeSwap", seat, i, j });
}

export function resetPrizes(tx: EngineTx, restore: boolean) {
  const s = tx.s,
    seat = effectSeat(tx),
    p = s.players[seat];
  if (restore) {
    const reset = s.progress.reset;
    if (reset) {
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

export function victory(tx: EngineTx, facts: VictoryFacts) {
  setWindow(tx, "V");
  emit(tx, { type: "victory", facts });
}

export function end(tx: EngineTx, result: MatchResult) {
  tx.s.result = result;
  tx.s.next = { type: "ended" };
  tx.s.window = "ended";
  emit(tx, { type: "result", result });
}
