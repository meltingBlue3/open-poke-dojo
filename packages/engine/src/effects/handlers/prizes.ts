import { canAttachEnergy } from "../../modifiers/index.js";
import { isBasic } from "../../domain/content.js";
import { board, definition } from "../../state/queries.js";
import { defineHandler, type NodeOf, type EffectExecContext, type EffectHandler } from "./types.js";
import { targetPrompt } from "../../choices/target.js";

export const discardPrizeAttachEnergy: EffectHandler<"discard_prize_attach_energy"> = {
  kind: "discard_prize_attach_energy",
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
  execute({ m, answer: d, result }) {
    if (d?.kind === "choose_option") {
      const hasTarget = m.markBurstPrize(d.option);
      if (hasTarget) return;
    } else if (d?.kind === "select_target") m.finishBurstPrize(Number(d.target.split("-").at(-1)));
    m.complete(result(1));
  },
  validateStepState(s, frame) {
    const state = frame.stepState;
    return (
      state?.kind === "discard_prize_attach_energy" &&
      s.players[frame.controller].prizes.some((x) => x.faceUp && x.card === state.burstPrize) &&
      definition(s, state.burstPrize).category === "energy"
    );
  },
};

function executeResetPrizes(
  { m, result }: EffectExecContext,
  n: NodeOf<"reset_prizes" | "restore_prizes">,
) {
  m.resetPrizes(n.kind === "restore_prizes");
  m.complete(result(1));
}

export const prizesHandlers = [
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
      return {
        ...base,
        kind: "select_cards",
        zone: "prizes",
        filterDesc: "exchange_prize",
        min: 0,
        allowZero: true,
        uniqueEntities: true,
        options,
        candidates,
      };
    },
    execute({ m, prompt, answer: d, result }) {
      if (!prompt) {
        m.complete(result(0));
        return;
      }
      if (d?.kind !== "select_cards") throw Error("prize selection required");
      const index = prompt.candidates!.findIndex((c) => c.searchRef === d.cards[0]);
      m.exchangePrize(index);
      m.complete(result(d.cards.length));
    },
  }),
  defineHandler("prize_swap", {
    execute({ m, result }, n) {
      m.swapPrizes(n.i, n.j);
      m.complete(result(1));
    },
  }),
  defineHandler("reset_prizes", { execute: executeResetPrizes }),
  defineHandler("restore_prizes", { execute: executeResetPrizes }),
] as const;
