import { flowOps, prizeOps } from "../operations.js";
import { canAttachEnergy } from "../../modifiers/index.js";
import { isBasic } from "../../domain/content.js";
import { board, definition } from "../../state/queries.js";
import { defineHandler, type NodeOf, type EffectExecContext } from "./types.js";
import { targetPrompt } from "../../choices/target.js";
import { cardPrompt, completeHandler } from "./shared.js";

export const discardPrizeAttachEnergy = defineHandler("discard_prize_attach_energy", {
  projectPromptMeta(_s, _frame, prompt) {
    if (prompt.kind === "choose_option") return { kind: "prize", prizeAction: "discard" };
    if (prompt.kind === "select_target") return { kind: "reason", reason: "attach_prize_energy" };
  },
  prompt({ s, frame, seat, generation, base }) {
    const p = s.players[seat];
    if (frame.stepState?.kind === "discard_prize_attach_energy") {
      const card = definition(s, frame.stepState.burstPrize);
      const prompt = targetPrompt(s, seat, generation, seat, "burst_energy_target");
      prompt.options = prompt.options.filter((_, i) =>
        canAttachEnergy(s, board(p)[i]!, card, "discard"),
      );
      return prompt.options.length ? prompt : null;
    }
    const options = p.prizes.filter((x) => x.card).map((x) => x.slot);
    return options.length
      ? { ...base, kind: "choose_option", reason: "discard_prize", options }
      : null;
  },
  execute({ tx, answer: d, result }) {
    if (d?.kind === "choose_option") {
      const hasTarget = prizeOps.markBurstPrize(tx, d.option);
      if (hasTarget) return;
    } else if (d?.kind === "select_target")
      prizeOps.finishBurstPrize(tx, Number(d.target.split("-").at(-1)));
    flowOps.complete(tx, result(1));
  },
  validateStepState(s, frame) {
    const state = frame.stepState;
    return (
      state?.kind === "discard_prize_attach_energy" &&
      s.players[frame.controller].prizes.some((x) => x.faceUp && x.card === state.burstPrize) &&
      definition(s, state.burstPrize).category === "energy"
    );
  },
});

function executeResetPrizes(
  { tx, result }: EffectExecContext,
  n: NodeOf<"reset_prizes" | "restore_prizes">,
) {
  prizeOps.resetPrizes(tx, n.kind === "restore_prizes");
  flowOps.complete(tx, result(1));
}

export const prizesHandlers = Object.freeze([
  defineHandler("exchange_prize", {
    prompt({ s, seat, generation, base }) {
      const p = s.players[seat];
      // Occupied Prize slots are face down. A taken slot stays empty through every shuffle.
      const cards = p.prizes.flatMap((slot) => (slot.card ? [slot.card] : []));
      if (!cards.length) return null;
      const candidates = cards.map((card, i) => ({
        searchRef: ["prizes", seat, generation, i].join("-"),
        print: s.instances[card]!.printId,
      }));
      const options = candidates.flatMap(({ searchRef }, i) =>
        isBasic(definition(s, cards[i]!)) ? [searchRef] : [],
      );
      return cardPrompt(
        base,
        "prizes",
        "exchange_prize",
        options,
        { min: 0, max: base.max },
        {
          allowZero: true,
          uniqueEntities: true,
          candidates,
        },
      );
    },
    execute({ tx, prompt, answer: d, result }) {
      if (!prompt) {
        flowOps.complete(tx, result(0));
        return;
      }
      if (d?.kind !== "select_cards") throw Error("prize selection required");
      const index = prompt.candidates!.findIndex((c) => c.searchRef === d.cards[0]);
      prizeOps.exchangePrize(tx, index);
      flowOps.complete(tx, result(d.cards.length));
    },
  }),
  completeHandler("prize_swap", ({ tx }, n) => prizeOps.swapPrizes(tx, n.i, n.j)),
  defineHandler("reset_prizes", { execute: executeResetPrizes }),
  defineHandler("restore_prizes", { execute: executeResetPrizes }),
] as const);
