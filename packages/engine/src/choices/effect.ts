import type { MatchState, PlayerPrompt, Decision } from "../state/model.js";
import { fitsCardSelection } from "./selection.js";
import { getEffectHandler } from "../effects/handlers/registry.js";
export { targetPrompt } from "./target.js";
export { owner } from "../effects/handlers/shared.js";
export function effectPrompt(s: MatchState, issuing = false): PlayerPrompt | null {
  const f = s.stack.at(-1)!,
    n = f.nodes[f.stepIndex]!,
    seat = f.controller;
  const handler = getEffectHandler(n.kind);
  const actor = handler.promptActor ? handler.promptActor(s, f, n) : seat;
  const generation = s.observerPromptSeq[actor] + Number(issuing);
  const base = { generation, seat: actor, max: 1 };
  return handler.prompt?.({ s, frame: f, seat, actor, issuing, generation, base }, n) ?? null;
}
export function validEffectChoice(p: PlayerPrompt, d: Decision) {
  switch (d.kind) {
    case "select_cards":
      return Array.isArray(d.cards) && fitsCardSelection(p, d.cards);
    case "choose_order": {
      const xs = d.order;
      return (
        Array.isArray(xs) &&
        xs.length >= (p.min ?? p.max) &&
        xs.length <= p.max &&
        new Set(xs).size === xs.length &&
        [...xs].every((x) => p.options.includes(x))
      );
    }
    case "allocate_counters": {
      if (
        !Array.isArray(d.allocations) ||
        d.allocations.length !== p.options.length ||
        !Array.from(d.allocations).every(
          (x) =>
            Number.isSafeInteger(x) &&
            x >= 0 &&
            x <= (p.maxPerTarget ?? p.max) &&
            (!p.fixedPerTarget || x === 0 || x === p.fixedPerTarget),
        )
      )
        return false;
      const total = d.allocations.reduce((a, b) => a + b, 0);
      return p.allowZero ? total <= p.total! : total === p.total;
    }
    case "select_target":
      return p.options.includes(d.target);
    case "choose_option":
      return p.options.includes(d.option);
    default:
      return false;
  }
}
