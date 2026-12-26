import { combatOps, flowOps } from "../operations.js";
import { other } from "../../domain/content.js";
import { board } from "../../state/queries.js";
import { defineHandler, type EffectPromptMeta } from "./types.js";
import { indices } from "./shared.js";
import { targetPrompt } from "../../choices/target.js";

export const counterHandlers = Object.freeze([
  defineHandler("move_counters", {
    prompt({ s, seat, frame: f, generation, base }, n) {
      const p = s.players[seat];
      const plan = f.stepState;
      if (plan?.kind !== "move_counters") {
        const prompt = targetPrompt(s, seat, generation, seat, "counter_source", true);
        return prompt.options.length ? prompt : null;
      }
      if (!plan.to) return targetPrompt(s, seat, generation, other(seat), "counter_target");
      const e = board(p).find((host) => host.id === plan.from)!;
      return {
        ...base,
        kind: "choose_option",
        reason: "counter_count",
        options: indices(Math.min(n.max, e.damageCounters)).map((i) => i + 1),
      };
    },
    execute({ tx, answer: d, result }) {
      if (d?.kind === "select_target") {
        combatOps.selectTransferTarget(tx, Number(d.target.split("-").at(-1)));
      } else if (d?.kind === "choose_option") {
        flowOps.complete(tx, result(d.option, combatOps.moveCounters(tx, d.option)));
      } else flowOps.complete(tx, result(0));
    },
    validateStepState(s, frame) {
      const plan = frame.stepState;
      return (
        plan?.kind === "move_counters" &&
        board(s.players[frame.controller]).some(
          (e) => e.id === plan.from && e.damageCounters > 0,
        ) &&
        (plan.to === undefined ||
          board(s.players[other(frame.controller)]).some((e) => e.id === plan.to))
      );
    },
    projectPromptMeta(s, frame, prompt) {
      const plan = frame.stepState;
      if (
        plan?.kind !== "move_counters" ||
        (prompt.reason !== "counter_target" && prompt.reason !== "counter_count")
      )
        return;
      const meta: EffectPromptMeta = { kind: "transfer" };
      const fromSlot = board(s.players[frame.controller]).findIndex((e) => e.id === plan.from);
      if (fromSlot >= 0) meta.transferFrom = fromSlot;
      if (plan.to) {
        const toSlot = board(s.players[other(frame.controller)]).findIndex((e) => e.id === plan.to);
        if (toSlot >= 0) meta.transferTo = toSlot;
      }
      return meta;
    },
  }),
  defineHandler("move_counters_from_each", {
    prompt({ s, seat, generation }) {
      const p = s.players[seat];
      return board(p).some((e) => e.damageCounters)
        ? targetPrompt(s, seat, generation, other(seat), "counter_target_all")
        : null;
    },
    execute({ tx, s, seat, answer: d, result }, n) {
      if (d?.kind === "select_target") {
        const target = board(s.players[other(seat)])[Number(d.target.split("-").at(-1))]!;
        const { count, blocked } = combatOps.moveCountersFromEach(tx, target, n.max);
        flowOps.complete(tx, result(count, { selectedTargets: [target.id], blocked }));
      } else flowOps.complete(tx, result(0));
    },
  }),
] as const);
