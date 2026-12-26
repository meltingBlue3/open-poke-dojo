import type { SeatId } from "../domain/content.js";
import { taskPrompt } from "./task.js";
import type { Position, PlayerPrompt, Decision } from "../state/model.js";
import { fitsCardSelection } from "./selection.js";
import { getEffectHandler } from "../effects/handlers/registry.js";
export { targetPrompt } from "./target.js";
export { owner } from "../effects/handlers/shared.js";
export function effectPrompt(s: Position, issuing = false): PlayerPrompt | null {
  const f = s.stack.at(-1)!,
    n = f.nodes[f.stepIndex]!,
    seat = f.controller;
  const handler = getEffectHandler(n.kind);
  const actor = handler.promptActor ? handler.promptActor(s, f, n) : seat;
  const generation = s.observerPromptSeq[actor] + Number(issuing);
  const base = { generation, seat: actor, max: 1 };
  return handler.prompt?.({ s, frame: f, seat, actor, issuing, generation, base }, n) ?? null;
}
function distinctOptions(p: PlayerPrompt, xs: number[], min: number, max = min) {
  return (
    Array.isArray(xs) &&
    xs.length >= min &&
    xs.length <= max &&
    new Set(xs).size === xs.length &&
    [...xs].every((x) => p.options.includes(x))
  );
}
export function validEffectChoice(p: PlayerPrompt, d: Decision) {
  switch (d.kind) {
    case "select_cards":
      return Array.isArray(d.cards) && fitsCardSelection(p, d.cards);
    case "choose_order":
      return distinctOptions(p, d.order, p.min ?? p.max, p.max);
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

export function promptFor(s: Position, seat: SeatId, kind: Decision["kind"]): PlayerPrompt {
  const prompt = taskPrompt(s, seat, kind) ?? effectPrompt(s);
  if (!prompt) throw Error("missing effect prompt");
  return prompt;
}

export function allowed(p: PlayerPrompt, d: Decision) {
  if (!d || p.kind !== d.kind) return false;
  switch (d.kind) {
    case "rps":
      return p.options.includes(d.sign);
    case "resolve":
      return Number.isInteger(d.index) && d.index >= 0 && d.index < p.options.length;
    case "overflow":
      return distinctOptions(p, d.indices, p.exact!);
    default:
      return validEffectChoice(p, d);
    case "placement":
    case "supplement":
      return allowedPlacement(p, d);
    case "order":
      return p.options.includes(d.choice);
    case "bonus":
      return Number.isInteger(d.count) && d.count >= 0 && d.count <= p.max;
    case "promote":
      return p.options.includes(d.bench);
    case "prize":
      return allowedPrize(p, d);
  }
}

function allowedPlacement(
  p: PlayerPrompt,
  d: Extract<Decision, { kind: "placement" | "supplement" }>,
) {
  if (!Array.isArray(d.bench) || d.bench.length > p.max) return false;
  if (d.kind === "placement" && d.active === "" && p.canDecline) return !d.bench.length;
  if (p.benchOptions && !d.bench.every((x) => p.benchOptions!.includes(x))) return false;
  const cards = d.kind === "placement" ? [d.active, ...d.bench] : d.bench;
  return new Set(cards).size === cards.length && cards.every((x) => p.options.includes(x));
}
function allowedPrize(p: PlayerPrompt, d: Extract<Decision, { kind: "prize" }>) {
  if ("slots" in d && "slot" in d) return false;
  return distinctOptions(p, "slots" in d ? d.slots : [d.slot], p.exact!);
}
