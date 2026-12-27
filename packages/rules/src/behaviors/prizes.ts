import {
  definition,
  isBasic,
  other,
  type ScriptState,
  type CardScript,
  type SeatId,
} from "@open-poke-dojo/engine";

export const inspectPrizes: CardScript = {
  id: "std.inspect-hidden-prizes",
  effectPrompt({ s, seat, prompt }) {
    const hidden = s.players[seat].prizes.filter((p) => p.card && !p.faceUp);
    if (!hidden.length) return null;
    return prompt.selectCards({
      seat,
      zone: "prizes",
      reason: "inspect_prizes",
      min: 0,
      max: 0,
      confirmEmpty: true,
      filter: (card) => hidden.some((p) => p.card === card),
    });
  },
  effectExecute({ s, seat, ops, result }) {
    const count = s.players[seat].prizes.filter((p) => p.card && !p.faceUp).length;
    ops.flow.complete(result(count, { visibleChange: false }));
  },
};

function occupied(s: ScriptState, seat: SeatId) {
  return s.players[seat].prizes.flatMap((p) => (p.card ? [p.slot] : []));
}

function orderOf(data: Record<string, unknown> | undefined): number[] {
  if (!data) return [];
  if (!Array.isArray(data.order) || !data.order.every(Number.isInteger))
    throw Error("invalid prize order");
  return data.order;
}

export const refillPrizes: CardScript = {
  id: "std.redeemable-ticket",
  canExecuteEffect: (s, seat) => occupied(s, seat).length > 0,
  effectPrompt({ s, seat, frame, prompt }) {
    const order = orderOf(frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined);
    const values = occupied(s, seat).filter((slot) => !order.includes(slot));
    return values.length > 1
      ? prompt.choose({ values, reason: "place_prize", targetSeat: seat })
      : null;
  },
  effectExecute({ s, seat, frame, answer, ops, result }) {
    const order = orderOf(frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined);
    const slots = occupied(s, seat);
    if (answer?.kind === "option")
      return ops.flow.setStepState({ order: [...order, answer.option] });
    // Bind the destination order before randomizing. A blind top exchange followed by
    // moving the old card to the bottom consumes the queue deck ++ shuffled prizes.
    // An empty deck leaves only the face-down permutation. Never stage prizes in hand.
    ops.flow.shuffle(seat, "prizes");
    const player = s.players[seat];
    if (player.deck.length) {
      for (const slot of [...order, ...slots.filter((i) => !order.includes(i))]) {
        const old = player.prizes[slot]!.card!;
        ops.zones.exchange(seat, { prize: slot }, "deck_top");
        ops.zones.move({ seat, from: "deck", to: "deck", cards: [old], position: "bottom" });
      }
    }
    ops.flow.complete(result(slots.length));
  },
  effectValidateStepState(s, frame, data) {
    const slots = occupied(s, frame.controller);
    const order = data.order;
    return (
      Object.keys(data).length === 1 &&
      Array.isArray(order) &&
      order.length > 0 &&
      order.length < slots.length &&
      new Set(order).size === order.length &&
      order.every((slot) => slots.includes(slot))
    );
  },
};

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
