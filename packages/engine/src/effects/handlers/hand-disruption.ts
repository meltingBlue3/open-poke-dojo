import { other } from "../../domain/content.js";
import type { EffectHandler } from "./types.js";

const indices = (length: number) => Array.from({ length }, (_, i) => i);

export const shuffleOpponentHandCard: EffectHandler<"shuffle_opponent_hand_card"> = {
  kind: "shuffle_opponent_hand_card",
  prompt({ s, frame, seat, generation, base }) {
    const hand = s.players[other(seat)].hand;
    if (!hand.length) return null;
    if (frame.stepState?.kind !== "shuffle_opponent_hand_card")
      return {
        ...base,
        kind: "choose_option",
        reason: "blind_hand",
        options: indices(hand.length),
      };
    const searchRef = "inspect-" + seat + "-" + generation;
    return {
      ...base,
      kind: "select_cards",
      zone: "hand",
      filterDesc: "inspect_opponent",
      min: 1,
      exact: 1,
      options: [searchRef],
      candidates: [{ searchRef, print: s.instances[frame.stepState.inspected]!.printId }],
    };
  },
  execute({ m, prompt, answer: d, result }) {
    if (!prompt) m.complete(result(0));
    else if (d?.kind === "choose_option") m.inspectOpponent(d.option);
    else {
      m.shuffleInspected();
      m.complete(result(1));
    }
  },
  validateStepState(s, frame) {
    const state = frame.stepState;
    return (
      state?.kind === "shuffle_opponent_hand_card" &&
      s.players[other(frame.controller)].hand.includes(state.inspected)
    );
  },
};

export const shuffleOpponentHandCards: EffectHandler<"shuffle_opponent_hand_cards"> = {
  kind: "shuffle_opponent_hand_cards",
  prompt({ s, frame, seat, generation, base }, n) {
    const hand = s.players[other(seat)].hand;
    if (!hand.length) return null;
    const count = Math.min(n.count, hand.length);
    const state =
      frame.stepState?.kind === "shuffle_opponent_hand_cards" ? frame.stepState : undefined;
    const selected = state?.inspectedCards;
    if (!selected)
      return {
        ...base,
        kind: "choose_option",
        reason: "blind_hand",
        options: indices(hand.length).filter((i) => !state?.blindSelected?.includes(i)),
      };
    const refs = Array.from(
      { length: selected.length },
      (_, i) => "blind-" + seat + "-" + generation + "-" + i,
    );
    return {
      ...base,
      kind: "select_cards",
      zone: "hand",
      filterDesc: "inspect_opponent",
      min: count,
      max: count,
      exact: count,
      uniqueEntities: true,
      options: refs,
      candidates: selected.map((id, i) => ({
        searchRef: refs[i]!,
        print: s.instances[id]!.printId,
      })),
    };
  },
  execute({ m, frame, prompt, answer: d, result }, n) {
    const selected =
      frame.stepState?.kind === "shuffle_opponent_hand_cards"
        ? frame.stepState.inspectedCards
        : undefined;
    if (!prompt) m.complete(result(0));
    else if (d?.kind === "choose_option" && !selected) m.selectBlindHandCard(d.option, n.count);
    else if (d?.kind === "select_cards") m.complete(result(m.shuffleInspectedCards()));
    else throw Error("blind hand selection required");
  },
  validateStepState(s, frame, n) {
    const state = frame.stepState;
    if (state?.kind !== "shuffle_opponent_hand_cards") return false;
    const { blindSelected, inspectedCards } = state;
    if (blindSelected !== undefined && inspectedCards !== undefined) return false;
    const hand = s.players[other(frame.controller)].hand;
    const count = Math.min(n.count, hand.length);
    if (blindSelected !== undefined)
      return (
        Array.isArray(blindSelected) &&
        blindSelected.length < count &&
        new Set(blindSelected).size === blindSelected.length &&
        Array.from(blindSelected).every((i) => Number.isInteger(i) && i >= 0 && i < hand.length)
      );
    return (
      Array.isArray(inspectedCards) &&
      inspectedCards.length === count &&
      new Set(inspectedCards).size === count &&
      Array.from(inspectedCards).every((id) => hand.includes(id))
    );
  },
};
