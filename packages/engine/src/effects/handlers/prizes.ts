import { targetPrompt } from "../../choices/target.js";
import { canAttachEnergy } from "../../modifiers/index.js";
import { board, definition } from "../../state/queries.js";
import type { EffectHandler } from "./types.js";

export const discardPrizeAttachEnergy: EffectHandler<"discard_prize_attach_energy"> = {
  kind: "discard_prize_attach_energy",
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
