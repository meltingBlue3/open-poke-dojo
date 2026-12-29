import { other, type SeatId } from "../domain/content.js";
import { board, basics } from "../state/queries.js";
import { executingAttack, copyableAttacks, damageTargets, options } from "../modifiers/rules.js";
import { targetPrompt } from "./target.js";
import type { Position, PlayerPrompt, Decision } from "../state/model.js";

// Task prompts are independent of the handler registry. An unanswered
// effect-node prompt is reconstructed from the frame by the interpreter.
export function taskPrompt(
  s: Position,
  seat: SeatId,
  kind: Decision["kind"],
): PlayerPrompt | undefined {
  const p = s.players[seat],
    base = { seat, kind, generation: s.observerPromptSeq[seat], max: 1 };
  switch (kind) {
    case "rps":
      return { ...base, options: ["rock", "paper", "scissors"] };
    case "resolve": {
      const task = s.progress.task!;
      const choices = { ...base, reason: task.kind, options: options(s, task) };
      if (task.kind === "copy_attack" && s.progress.strike?.discardedTop) {
        const move = executingAttack(s, task.move)!.declared;
        return {
          ...choices,
          attackNames: copyableAttacks(s, move).map((a) => a.body.name.slice(0, 160)),
        };
      }
      if (task.kind !== "copy_bench_attack") return choices;
      const move = executingAttack(s, task.move)?.declared;
      return {
        ...choices,
        attackNames: move
          ? copyableAttacks(s, move).map((a) =>
              ("备战 " + (a.index + 1) + " · " + a.name + " · " + a.body.name).slice(0, 160),
            )
          : [],
      };
    }
    case "overflow": {
      const t = s.pendingOverflows[0]!;
      return {
        ...base,
        overflow: t.host
          ? { kind: "tools", target: board(p).findIndex((e) => e.id === t.host) }
          : { kind: "bench" },
        options: [...t.options],
        max: t.excess,
        exact: t.excess,
        min: t.excess,
      };
    }
    default:
      return resolutionPrompt(s, base);
    case "placement":
      return {
        ...base,
        options: basics(s, seat),
        benchOptions: basics(s, seat, true),
        canDecline: !basics(s, seat, false, true).length,
        max: 5,
      };
    case "supplement":
      return { ...base, options: basics(s, seat, true), max: 5 - p.bench.length };
    case "order":
      return { ...base, options: ["first", "second"] };
    case "bonus":
      return { ...base, options: [], max: p.mulliganBonusMax };
    case "promote":
      return { ...base, options: p.bench.map((_, i) => i) };
    case "prize": {
      const exact = s.pendingPrizes.filter((x) => x.seat === seat).length;
      return {
        ...base,
        min: exact,
        max: exact,
        exact,
        uniqueEntities: true,
        options: p.prizes.filter((x) => x.card).map((x) => x.slot),
      };
    }
  }
}

function resolutionPrompt(
  s: Position,
  base: Pick<PlayerPrompt, "seat" | "kind" | "generation" | "max">,
): PlayerPrompt | undefined {
  const { seat, kind } = base;
  if (kind === "choose_order" && s.progress.task?.kind === "damage_response_order") {
    const options = s.progress.damageResponses!.map((_, i) => i);
    return { ...base, options, min: options.length, max: options.length };
  }
  if (kind === "select_target" && s.progress.task?.kind === "damage_target") {
    const prompt = targetPrompt(s, seat, base.generation, other(seat), "damage_target");
    const task = s.progress.task;
    const { slots } = damageTargets(s, executingAttack(s, task.move));
    prompt.options = prompt.options.filter(
      (_, i) => slots.includes(i) && !task.chosen?.includes(i),
    );
    return prompt;
  }
}
