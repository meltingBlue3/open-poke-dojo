import { board } from "../state/board.js";
import type { Decision } from "../state/model.js";
import type { EffectNode, ResolutionFrame, StepResult } from "../resolution/frame.js";
import { executingAttack } from "../modifiers/rules.js";
import type { Mutation } from "./mutate.js";
import { getEffectHandler } from "./handlers/registry.js";
import { checkpoint } from "../checkpoints/knockout.js";
import { endTurn } from "../lifecycle/turn.js";
import { hit } from "../lifecycle/attack.js";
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
export function finishAttack(m: Mutation) {
  if (m.s.window !== "A6") {
    m.finishDamage();
    const s = m.s;
    const attacker = board(s.players[s.current]).find((e) => e.id === s.progress.strike?.user);
    const start = s.events.findLastIndex((event) => event.type === "attack");
    const counters = s.events
      .slice(start + 1)
      .reduce(
        (sum, event) => sum + (event.type === "damage" ? (event.retaliationCounters ?? 0) : 0),
        0,
      );
    if (attacker && counters) m.countersOn(s.current, attacker, counters);
    if ((m.s.progress.damageResponses?.length ?? 0) > 1)
      return m.request({ kind: "damage_response_order" });
  }
  if (m.nextDamageResponse()) return resolve(m);
  m.window("A7");
  checkpoint(m);
}
function completeChild(m: Mutation, f: ResolutionFrame) {
  const s = m.s;
  if (s.progress.borrowed?.parent === s.stack.at(-1)?.frameId) m.releaseBorrow();
  const effects = f.locals.filter((x) => !x.paidCards);
  const selectedCards = effects.findLast((x) => x.selectedCards)?.selectedCards;
  const selectedTargets = effects.findLast((x) => x.selectedTargets)?.selectedTargets;
  m.complete(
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
function finishPreDamage(m: Mutation, f: ResolutionFrame) {
  const s = m.s;
  const declaration = s.events.findLast((event) => event.type === "attack");
  if (!declaration) throw Error("missing pre-damage declaration");
  const resource = executingAttack(s, declaration.attack)?.body;
  if (resource?.prizeOrEnergyDamage) {
    const selected = f.locals[0];
    return hit(
      m,
      declaration.attack,
      resource.damage + (selected?.actualCount ?? 0) * resource.prizeOrEnergyDamage.per,
      [],
      resource.prizeOrEnergyDamage.kind === "lost_board_energy"
        ? selected?.selectedCards
        : undefined,
    );
  }
  const count = resource?.preDamageCount;
  if (resource && count)
    return hit(
      m,
      declaration.attack,
      resource.damage + (f.locals[count.step]?.actualCount ?? 0) * count.per,
    );
  return hit(m, declaration.attack);
}
function finishFrame(m: Mutation, f: ResolutionFrame): "continue" | void {
  if (f.returnTarget === "M") m.dispose("discard");
  m.popFrame();
  switch (f.returnTarget) {
    case "parent":
      completeChild(m, f);
      return "continue";
    case "A4":
      return finishPreDamage(m, f);
    case "A6":
    case "A7":
      return finishAttack(m);
    case "checkpoint":
      return checkpoint(m);
    case "Z":
      return endTurn(m);
    case "M":
      m.effectCheckpoint();
      return checkpoint(m);
  }
}
export function resolve(m: Mutation, answer?: Decision) {
  const s = m.s;
  while (s.stack.length) {
    const f = s.stack.at(-1)!,
      seat = f.controller,
      n = f.nodes[f.stepIndex];
    if (!n) {
      if (finishFrame(m, f) === "continue") continue;
      return;
    }
    if (!answer && m.interrupt({ kind: "effect" })) return;
    const d = answer;
    answer = undefined;
    const prompt = effectPrompt(s, !d);
    if (prompt && !d) return m.prompt(prompt);
    function child(
      nodes: EffectNode[],
      target = f.iterationTarget,
      remaining = f.remainingIterationTargets,
    ) {
      m.pushFrame(nodes, f.sourceCards, "parent", target, remaining);
    }
    const handler = getEffectHandler(n.kind);
    const outcome = handler.execute({ m, s, frame: f, seat, prompt, answer: d, result, child }, n);
    if (outcome === "yield") return;
  }
}
