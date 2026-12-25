import { definition, other, type CardBehavior } from "@open-poke-dojo/engine";

export const inspectHandParalyzeOnEnergy: CardBehavior = {
  id: "rules.inspect-hand-paralyze-on-energy",
  effectExecute({ s, seat, m, child, result }) {
    m.inspectRivalHand(seat);
    if (s.players[other(seat)].hand.some((id) => definition(s, id).category === "energy"))
      child([{ kind: "condition", side: "opponent", spec: { kind: "paralysis" } }]);
    else m.complete(result(0));
  },
};

export const inspectHandBottomTrainer: CardBehavior = {
  id: "rules.inspect-hand-bottom-trainer",
  canExecuteEffect(s, seat) {
    return s.players[other(seat)].hand.length > 0;
  },
  effectPrompt({ s, seat, generation, base }) {
    const rival = other(seat);
    const hand = s.players[rival].hand;
    if (!hand.length) return null;
    const candidates = hand.map((id, index) => ({
      searchRef: ["inspect", seat, generation, index].join("-"),
      print: s.instances[id]!.printId,
    }));
    const options = candidates.flatMap((candidate, index) =>
      definition(s, hand[index]!).category === "trainer" ? [candidate.searchRef] : [],
    );
    const count = Number(options.length > 0);
    return {
      ...base,
      kind: "select_cards",
      zone: "hand",
      targetSeat: rival,
      reason: "inspect_hand_bottom_trainer",
      filterDesc: "inspect_hand_bottom_trainer",
      min: count,
      max: count,
      exact: count,
      allowZero: !count,
      options,
      candidates,
    };
  },
  effectExecute({ s, seat, m, prompt, answer, result }) {
    if (!prompt) {
      m.complete(result(0));
      return;
    }
    if (answer?.kind !== "select_cards") throw Error("inspection confirmation required");
    m.inspectRivalHand(seat);
    const ref = answer.cards[0];
    const rival = other(seat);
    if (ref !== undefined) {
      const index = prompt.candidates!.findIndex((candidate) => candidate.searchRef === ref);
      const card = s.players[rival].hand[index]!;
      m.putHandCardBottom(rival, card);
      m.complete(result(1, { selectedCards: [card] }));
    } else m.complete(result(0));
  },
};
