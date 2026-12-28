import { type EngineTx, boardOps, flowOps } from "./operations.js";
import type { Decision } from "../state/model.js";
import type { EffectNode, ResolutionFrame, StepResult } from "../resolution/frame.js";
import { getEffectHandler } from "./handlers/registry.js";
import { effectPrompt } from "../choices/effect.js";
function result(actualCount: number, extra: Partial<StepResult> = {}): StepResult {
  return {
    actualCount,
    executed: actualCount > 0,
    visibleChange: actualCount > 0,
    blocked: false,
    ...extra,
  };
}
export { branch } from "./handlers/control.js";
function completeChild(tx: EngineTx, f: ResolutionFrame) {
  const s = tx.s;
  if (s.progress.borrowed?.parent === s.stack.at(-1)?.frameId) flowOps.releaseBorrow(tx);
  const effects = f.locals.filter((x) => !x.paidCards);
  const selectedCards = effects.findLast((x) => x.selectedCards)?.selectedCards;
  const selectedTargets = effects.findLast((x) => x.selectedTargets)?.selectedTargets;
  flowOps.complete(
    tx,
    result(
      effects.reduce((sum, x) => sum + (x.executed ? x.actualCount : 0), 0),
      {
        ...(selectedCards ? { selectedCards } : {}),
        ...(selectedTargets ? { selectedTargets } : {}),
        blocked: effects.some((x) => x.blocked),
        executed: effects.some((x) => x.executed),
        visibleChange: effects.some((x) => x.visibleChange),
      },
    ),
  );
}

// Execute nested effects synchronously. Only the lifecycle chooses the next phase.
export function runFrames(tx: EngineTx, answer?: Decision): ResolutionFrame | undefined {
  const s = tx.s;
  while (s.stack.length) {
    const f = s.stack.at(-1)!,
      seat = f.controller,
      n = f.nodes[f.stepIndex];
    if (!n) {
      if (f.returnTarget === "M") flowOps.dispose(tx);
      flowOps.popFrame(tx);
      if (f.returnTarget !== "parent") return f;
      completeChild(tx, f);
      continue;
    }
    if (!answer && boardOps.interrupt(tx, { kind: "effect" })) return;
    // Structural nodes may lead to an optional entry gate without starting the ability.
    if (
      s.stack[0]?.reaction &&
      !["sequence", "conditional", "dependent", "optional"].includes(n.kind)
    )
      flowOps.acceptTrigger(tx);
    const d = answer;
    answer = undefined;
    const prompt = effectPrompt(s, !d);
    if (prompt && !d) {
      flowOps.prompt(tx, prompt);
      return;
    }
    function child(
      nodes: EffectNode[],
      target = f.iterationTarget,
      remaining = f.remainingIterationTargets,
    ) {
      flowOps.pushFrame(tx, nodes, f.sourceCards, "parent", target, remaining);
    }
    const handler = getEffectHandler(n.kind);
    const outcome = handler.execute({ tx, s, frame: f, seat, prompt, answer: d, result, child }, n);
    if (outcome === "yield") return;
  }
}
