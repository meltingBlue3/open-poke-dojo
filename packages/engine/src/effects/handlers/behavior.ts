import { getCardScript } from "../../behaviors/registry.js";
import { isSerializableJson } from "../../behaviors/types.js";
import { withRuleOps } from "../../behaviors/mutation.js";
import { readView } from "../../behaviors/view.js";
import { RefCodec, promptBuilder } from "../../behaviors/prompt.js";
import { clone, type Position } from "../../state/model.js";
import { defineHandler } from "./types.js";

function plugin(s: Position, id: string) {
  const b = getCardScript(id, s.behaviors);
  if (!b.effectExecute) throw Error("missing effectExecute for card behavior: " + id);
  return b;
}

export const behaviorHandler = defineHandler("behavior", {
  promptActor(s, frame, n) {
    const { effectPromptActor } = plugin(s, n.id);
    if (!effectPromptActor) return frame.controller;
    const v = readView({ s, frame, n });
    return effectPromptActor(v.s, v.frame, v.n.params);
  },
  prompt({ s, frame, seat, actor, base }, n) {
    const v = readView({ s, frame, n });
    const selection = plugin(s, n.id).effectPrompt?.(
      { s: v.s, frame: v.frame, seat, actor, prompt: promptBuilder },
      v.n.params,
    );
    const prompt = new RefCodec(v.s, base).encode(selection ?? null);
    if (!prompt) return null;
    if (!isSerializableJson(prompt)) throw Error("invalid behavior prompt");
    return clone(prompt);
  },
  execute({ tx, s, frame, seat, prompt, answer, result }, n) {
    const v = readView({ s, frame, n });
    const script = plugin(s, n.id);
    const ctx = { s: v.s, frame: v.frame, seat };
    const selection =
      prompt &&
      script.effectPrompt?.({ ...ctx, actor: prompt.seat, prompt: promptBuilder }, v.n.params);
    const choice =
      prompt && answer
        ? new RefCodec(v.s, { seat: prompt.seat, generation: prompt.generation, max: 1 }).decode(
            selection ?? null,
            answer,
          )
        : undefined;
    return withRuleOps(tx, (ops) =>
      script.effectExecute!({ ...ctx, ops, answer: choice, result }, v.n.params),
    );
  },
  projectPromptMeta(s, frame, prompt, seat, n) {
    const v = readView({ s, frame, n });
    const kind =
      prompt.kind === "select_target"
        ? "entity"
        : prompt.kind === "choose_option"
          ? "option"
          : prompt.zone === "attachment"
            ? "attachments"
            : "cards";
    return plugin(s, n.id).effectProjectPromptMeta?.(v.s, v.frame, kind, seat, v.n.params);
  },
  validateStepState(s, frame, n) {
    const plan = frame.stepState;
    if (
      plan?.kind !== "behavior" ||
      plan.id !== n.id ||
      !plan.data ||
      typeof plan.data !== "object" ||
      Array.isArray(plan.data) ||
      !isSerializableJson(plan.data)
    )
      return false;
    const v = readView({ s, frame, plan, n });
    return (
      plugin(s, n.id).effectValidateStepState?.(v.s, v.frame, v.plan.data, v.n.params) ?? false
    );
  },
});

/** Reject corrupt persisted state before JSON cloning could normalize it or the next step could consume it. */
export function assertBehaviorFrameStates(s: Position) {
  for (const frame of s.stack) {
    const n = frame.nodes[frame.stepIndex];
    if (
      frame.stepState === undefined ||
      (n?.kind !== "behavior" && frame.stepState?.kind !== "behavior")
    )
      continue;
    if (n?.kind !== "behavior" || !behaviorHandler.validateStepState!(s, frame, n))
      throw Error("invalid behavior step state");
  }
}
