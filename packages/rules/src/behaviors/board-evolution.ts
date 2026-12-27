import {
  board,
  definition,
  evolvesFrom,
  type CardInstanceId,
  type CardScript,
  type ScriptState,
  type SeatId,
} from "@open-poke-dojo/engine";

// The exclusion applies to the printed evolution, not the host or any suppressed Ability.
function eligible(s: ScriptState, seat: SeatId, card: CardInstanceId) {
  const next = definition(s, card);
  return (
    next.category === "pokemon" &&
    !next.abilities.length &&
    board(s.players[seat]).some((host) => evolvesFrom(s, host, card))
  );
}

export const salvatore: CardScript = {
  id: "std.salvatore",
  effectPrompt({ s, seat, frame, prompt }) {
    const plan = frame.stepState;
    if (plan?.kind === "behavior") {
      const selected = s.players[seat].deck.find((id) => id === plan.data.card)!;
      return prompt.selectEntities({
        seat,
        reason: "evolve_from_deck_target",
        filter: (host) => evolvesFrom(s, host, selected),
      });
    }
    return prompt.selectCards({
      seat,
      zone: "deck",
      reason: "evolve_from_deck",
      min: 0,
      max: 1,
      filter: (id) => eligible(s, seat, id),
      revealAllToActor: true,
      confirmEmpty: true,
    });
  },
  effectExecute({ s, seat, frame, ops, answer, result }) {
    if (answer?.kind === "cards" && answer.cards.length)
      return ops.flow.setStepState({ card: answer.cards[0] });
    const plan = frame.stepState;
    if (plan?.kind !== "behavior") return ops.flow.complete(result(0));
    const card = s.players[seat].deck.find((id) => id === plan.data.card);
    if (!card || answer?.kind !== "entity") throw Error("missing evolution target");
    const applied = ops.board.evolveFromDeck({ seat, id: answer.entity }, card);
    ops.flow.complete(
      result(Number(applied), { blocked: !applied, selectedTargets: [answer.entity] }),
    );
  },
  effectValidateStepState(s, frame, data) {
    const seat = frame.controller;
    return (
      Object.keys(data).length === 1 &&
      s.players[seat].deck.some((id) => id === data.card && eligible(s, seat, id))
    );
  },
};
