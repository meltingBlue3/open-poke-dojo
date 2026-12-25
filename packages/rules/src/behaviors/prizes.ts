import { other, type BehaviorState, type CardBehavior, type SeatId } from "@open-poke-dojo/engine";

function validPrizeSlots(s: BehaviorState, seat: SeatId) {
  return s.players[other(seat)].prizes.flatMap((slot, index) =>
    slot.card !== null && !slot.faceUp ? [index] : [],
  );
}

export const swapOpponentPrizeDeckTop: CardBehavior = {
  id: "rules.swap-opponent-prize-deck-top",
  canExecuteEffect(s, seat) {
    return s.players[other(seat)].deck.length > 0 && validPrizeSlots(s, seat).length > 0;
  },
  effectPrompt({ s, seat, base }) {
    const rival = other(seat);
    const options = validPrizeSlots(s, seat);
    return s.players[rival].deck.length && options.length
      ? {
          ...base,
          kind: "choose_option",
          targetSeat: rival,
          reason: "swap_opponent_prize_deck_top",
          options,
        }
      : null;
  },
  effectProjectPromptMeta() {
    return { kind: "prize", prizeAction: "swap_deck_top" };
  },
  effectExecute({ m, seat, prompt, answer, result }) {
    if (!prompt) {
      m.complete(result(0));
      return;
    }
    if (answer?.kind !== "choose_option") throw Error("prize slot required");
    m.swapPrizeWithDeckTop(other(seat), answer.option);
    m.complete(result(1));
  },
};
