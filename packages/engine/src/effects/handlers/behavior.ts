import { getCardBehavior } from "../../behaviors/registry.js";
import { isSerializableJson } from "../../behaviors/types.js";
import { withBehaviorMutation } from "../../behaviors/mutation.js";
import { readView } from "../../behaviors/view.js";
import { clone, type Position } from "../../state/model.js";
import { defineHandler } from "./types.js";

function plugin(s: Position, id: string) {
  const b = getCardBehavior(id, s.behaviors);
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
  prompt(ctx, n) {
    const v = readView({ ctx, n });
    const prompt = plugin(ctx.s, n.id).effectPrompt?.(v.ctx, v.n.params);
    if (!prompt) return null;
    if (!isSerializableJson(prompt)) throw Error("invalid behavior prompt");
    return clone(prompt);
  },
  execute({ tx, s, frame, seat, prompt, answer, result }, n) {
    const v = readView({ s, frame, prompt, answer, n });
    return withBehaviorMutation(tx, (mut) =>
      plugin(s, n.id).effectExecute!(
        {
          m: mut,
          s: v.s,
          frame: v.frame,
          seat,
          prompt: v.prompt,
          answer: v.answer,
          result,
          child(
            nodes,
            target = frame.iterationTarget,
            remaining = frame.remainingIterationTargets,
          ) {
            mut.pushFrame(nodes, frame.sourceCards, "parent", target, remaining);
          },
        },
        v.n.params,
      ),
    );
  },
  projectPromptMeta(s, frame, prompt, seat, n) {
    const v = readView({ s, frame, prompt, n });
    return plugin(s, n.id).effectProjectPromptMeta?.(v.s, v.frame, v.prompt, seat, v.n.params);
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
