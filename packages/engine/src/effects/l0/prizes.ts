import { type SeatId } from "../../domain/content.js";
import { remainingPrizes } from "../../state/queries.js";
import { Unresolved, prizeOpportunity, dreamCandidates } from "../../modifiers/rules.js";
import { queryEffectiveBenchLimit } from "../../modifiers/index.js";
import type { MatchResult } from "../../state/model.js";
import type { VictoryFacts } from "../../checkpoints/victory.js";
import { type EngineTx, setWindow, flip, effectSeat, request, emit, ask } from "./core.js";
import { shuffleDeck, reveal } from "./zones.js";
import { moveCards, takeForPlay } from "./movement.js";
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

export function flipPrize(tx: EngineTx, slot: number, allowFaceUp = false) {
  const item = tx.s.players[effectSeat(tx)].prizes[slot]!;
  if (!item.card || (item.faceUp && !allowFaceUp)) throw Error("expected a face-down prize");
  if (!item.faceUp) emit(tx, { type: "prizeFaceUp", seat: effectSeat(tx), slot, card: item.card });
  item.faceUp = true;
  reveal(tx, [item.card]);
  return item.card;
}

export { swapPrizes, shufflePrizes, exchangeStaged } from "./movement.js";

export function victory(tx: EngineTx, facts: VictoryFacts) {
  setWindow(tx, "V");
  emit(tx, { type: "victory", facts });
}

export function end(tx: EngineTx, result: MatchResult) {
  tx.s.triggers = [];
  tx.s.result = result;
  tx.s.next = { type: "ended" };
  tx.s.window = "ended";
  emit(tx, { type: "result", result });
}
