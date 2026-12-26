import { flowOps, zonesOps } from "../operations.js";
import { other } from "../../domain/content.js";
import {
  defineHandler,
  type EffectPromptContext,
  type EffectExecContext,
  type NodeOf,
} from "./types.js";
import { indices, cardPrompt } from "./shared.js";

type Blind = NodeOf<"shuffle_opponent_hand_card" | "shuffle_opponent_hand_cards">;
function promptBlind({ s, frame, seat, generation, base }: EffectPromptContext, n: Blind) {
  const hand = s.players[other(seat)].hand,
    plan = frame.stepState;
  if (!hand.length) return null;
  const single = n.kind === "shuffle_opponent_hand_card";
  const selected =
    plan?.kind === "shuffle_opponent_hand_card"
      ? [plan.inspected]
      : plan?.kind === "shuffle_opponent_hand_cards"
        ? plan.inspectedCards
        : undefined;
  const blind = plan?.kind === "shuffle_opponent_hand_cards" ? plan.blindSelected : undefined;
  if (!selected)
    return {
      ...base,
      kind: "choose_option" as const,
      reason: "blind_hand",
      options: indices(hand.length).filter((i) => !blind?.includes(i)),
    };
  const refs = selected.map((_, i) =>
    single ? "inspect-" + seat + "-" + generation : "blind-" + seat + "-" + generation + "-" + i,
  );
  const count = single ? 1 : Math.min(n.count, hand.length);
  const candidates = selected.map((id, i) => ({
    searchRef: refs[i]!,
    print: s.instances[id]!.printId,
  }));
  return cardPrompt(base, "hand", "inspect_opponent", refs, count, {
    candidates,
    ...(single ? {} : { uniqueEntities: true }),
  });
}
function executeBlind({ tx, prompt, answer: d, result }: EffectExecContext, n: Blind) {
  if (!prompt) flowOps.complete(tx, result(0));
  else if (d?.kind === "choose_option") {
    if (n.kind === "shuffle_opponent_hand_card") zonesOps.inspectOpponent(tx, d.option);
    else zonesOps.selectBlindHandCard(tx, d.option, n.count);
  } else if (d?.kind === "select_cards")
    flowOps.complete(
      tx,
      result(zonesOps.shuffleInspectedCards(tx, n.kind === "shuffle_opponent_hand_card")),
    );
  else throw Error("blind hand selection required");
}
export const shuffleOpponentHandCard = defineHandler("shuffle_opponent_hand_card", {
  prompt: promptBlind,
  execute: executeBlind,
  validateStepState(s, frame) {
    const state = frame.stepState;
    return (
      state?.kind === "shuffle_opponent_hand_card" &&
      s.players[other(frame.controller)].hand.includes(state.inspected)
    );
  },
});
export const shuffleOpponentHandCards = defineHandler("shuffle_opponent_hand_cards", {
  prompt: promptBlind,
  execute: executeBlind,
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
});
