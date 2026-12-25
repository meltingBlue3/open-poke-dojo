import { discardRecoveryChoices } from "../../choices/discard-recovery.js";
import { defineHandler } from "./types.js";
import { selectedCards } from "./shared.js";

/** Internal continuation created by recover_discard; not an authored effect node. */
export const discardRecoveryHandler = defineHandler("discard_recovery", {
  prompt({ s, seat, frame, base }) {
    const choices = discardRecoveryChoices(s, seat, frame.sourceCards[0]!);
    if (!choices) throw Error("invalid discard recovery");
    return {
      ...base,
      kind: "select_cards",
      zone: "hand",
      filterDesc: "discard_cost",
      options: choices.options,
      min: choices.count,
      max: choices.count,
      exact: choices.count,
    };
  },
  execute({ m, s, frame, seat, prompt, answer, result }) {
    const source = frame.sourceCards[0]!;
    const choices = discardRecoveryChoices(s, seat, source);
    if (!choices || !prompt || answer?.kind !== "select_cards")
      throw Error("invalid discard recovery");
    const cards = selectedCards(s, seat, prompt, answer);
    if (
      cards.length !== choices.count ||
      new Set(cards).size !== choices.count ||
      answer.cards.some((ref) => !choices.options.includes(ref))
    )
      throw Error("invalid discard recovery cost");
    m.discard(cards, true);
    m.reveal([source]);
    m.recover([source], "hand");
    m.complete(result(1, { paidCards: cards, selectedCards: [source] }));
  },
});
