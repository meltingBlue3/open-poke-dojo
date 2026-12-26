import { definition, other, type CardScript } from "@open-poke-dojo/engine";
export const inspectHandParalyzeOnEnergy: CardScript = {
  id: "rules.inspect-hand-paralyze-on-energy",
  effectExecute({ s, seat, ops, result }) {
    ops.zones.inspect(other(seat), "hand");
    if (s.players[other(seat)].hand.some((id) => definition(s, id).category === "energy"))
      ops.flow.pushSubFrame([{ kind: "condition", side: "opponent", spec: { kind: "paralysis" } }]);
    else ops.flow.complete(result(0));
  },
};
export const inspectHandBottomTrainer: CardScript = {
  id: "rules.inspect-hand-bottom-trainer",
  canExecuteEffect(s, seat) {
    return s.players[other(seat)].hand.length > 0;
  },
  effectPrompt({ s, seat, prompt }) {
    return prompt.selectCards({
      seat: other(seat),
      zone: "hand",
      max: 1,
      reason: "inspect_hand_bottom_trainer",
      revealAllToActor: true,
      confirmEmpty: true,
      filter: (id) => definition(s, id).category === "trainer",
    });
  },
  effectExecute({ seat, ops, answer, result }) {
    if (answer?.kind !== "cards") return ops.flow.complete(result(0));
    const rival = other(seat);
    ops.zones.inspect(rival, "hand");
    if (!answer.cards.length) return ops.flow.complete(result(0));
    ops.zones.move({
      seat: rival,
      from: "hand",
      to: "deck",
      position: "bottom",
      cards: answer.cards,
    });
    ops.flow.complete(result(1, { selectedCards: answer.cards }));
  },
};
