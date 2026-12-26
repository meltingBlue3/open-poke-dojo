import {
  definition,
  type CardScript,
  type ScriptState,
  type CardInstanceId,
  type SeatId,
} from "@open-poke-dojo/engine";

const cost = 2;
function eligible(s: ScriptState, seat: SeatId, source: CardInstanceId | undefined) {
  const p = s.players[seat];
  if (!source || !p.discard.includes(source)) return [];
  const name = definition(s, source).name;
  return p.hand.filter((card) => definition(s, card).name !== name);
}

/** The exact hand payment and public return commit together, independently of Supporter use. */
export const discardRecovery: CardScript = {
  id: "discard.recover",
  tactic: "recover_supporter",
  passiveZones: ["discard"],
  legalMainActions({ s, seat, card, action }) {
    return eligible(s, seat, card).length >= cost ? [action()] : [];
  },
  canExecuteEffect: (s, seat, source) => eligible(s, seat, source).length >= cost,
  effectPrompt({ s, seat, frame, prompt }) {
    const cards = eligible(s, seat, frame.sourceCards[0]);
    if (cards.length < cost) throw Error("unavailable discard action");
    return prompt.selectCards({
      seat,
      zone: "hand",
      reason: "discard_cost",
      min: cost,
      max: cost,
      filter: (card) => cards.includes(card),
    });
  },
  effectExecute({ s, seat, frame, answer, ops, result }) {
    const source = frame.sourceCards[0]!;
    const cards = eligible(s, seat, source);
    if (
      answer?.kind !== "cards" ||
      answer.cards.length !== cost ||
      new Set(answer.cards).size !== cost ||
      !answer.cards.every((card) => cards.includes(card))
    )
      throw Error("invalid discard action cost");
    ops.zones.move({ from: "hand", to: "discard", seat, cards: answer.cards, cost: true });
    ops.zones.move({ from: "discard", to: "hand", seat, cards: [source], reveal: "public" });
    ops.flow.complete(result(1, { paidCards: answer.cards, selectedCards: [source] }));
  },
};
