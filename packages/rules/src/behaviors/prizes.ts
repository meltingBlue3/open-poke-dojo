import {
  definition,
  isBasic,
  other,
  type ScriptState,
  type CardScript,
  type SeatId,
} from "@open-poke-dojo/engine";

function validPrizeSlots(s: ScriptState, seat: SeatId) {
  return s.players[other(seat)].prizes.flatMap((slot, index) =>
    slot.card !== null && !slot.faceUp ? [index] : [],
  );
}

export const swapOpponentPrizeDeckTop: CardScript = {
  id: "rules.swap-opponent-prize-deck-top",
  canExecuteEffect(s, seat) {
    return s.players[other(seat)].deck.length > 0 && validPrizeSlots(s, seat).length > 0;
  },
  effectPrompt({ s, seat, prompt }) {
    const rival = other(seat);
    const options = validPrizeSlots(s, seat);
    return s.players[rival].deck.length && options.length
      ? prompt.choose({
          targetSeat: rival,
          reason: "swap_opponent_prize_deck_top",
          values: options,
        })
      : null;
  },
  effectProjectPromptMeta() {
    return { kind: "prize", prizeAction: "swap_deck_top" };
  },
  effectExecute({ ops, seat, answer, result }) {
    if (!answer) {
      ops.flow.complete(result(0));
      return;
    }
    if (answer?.kind !== "option") throw Error("prize slot required");
    ops.zones.exchange(other(seat), { prize: answer.option }, "deck_top");
    ops.flow.complete(result(1));
  },
};

export const exchangePrize: CardScript = {
  id: "prize.exchange",
  acceptsCard: (d) => !!isBasic(d),
  validateParams: (params) => params?.consumeSource === true && Object.keys(params).length === 1,
  canExecuteEffect: (s, seat) => s.players[seat].prizes.some((x) => x.card),
  effectPrompt({ s, seat, prompt }) {
    return prompt.selectCards({
      zone: "prizes",
      seat,
      reason: "exchange_prize",
      revealAllToActor: true,
      confirmEmpty: true,
      min: 0,
      max: 1,
      filter: (card) => !!isBasic(definition(s, card)),
    });
  },
  effectExecute({ s, seat, ops, frame, answer, result }) {
    const card = answer?.kind === "cards" ? answer.cards[0] : undefined;
    if (card) {
      const slot = s.players[seat].prizes.findIndex((x) => x.card === card);
      if (slot < 0 || !isBasic(definition(s, card))) throw Error("invalid prize exchange");
      ops.zones.exchange(seat, { prize: slot }, { staged: frame.sourceCards[0]!, shuffle: true });
    } else ops.flow.shuffle(seat, "prizes");
    ops.flow.complete(result(card ? 1 : 0));
  },
};
