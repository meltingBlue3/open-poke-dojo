import type { InvariantCheck } from "../state/evidence.js";
import { seats } from "../domain/content.js";
import { board, attemptedTrainer, remainingHP } from "../state/queries.js";
import type { Position } from "../state/model.js";

export function checkObligations(s: Position, check: InvariantCheck) {
  const g = s.progress,
    t = g.task,
    open = s.next.type === "action",
    f = s.stack.at(-1);
  checkConditionValues(s, check);
  checkDeadline(s, check);
  if (open) {
    const queued = [s.stack, s.pendingPrizes, s.staging, s.pendingOverflows, s.triggers].some(
      (x) => x.length,
    );
    const canAct = !queued && !g.reset && !g.borrowed && !g.interrupted && !t;
    check("I06", canAct, "main window obligations");
  }
  if (t) {
    const interactive = [
      "designation",
      "discard_energy",
      "rps",
      "second",
      "switch",
      "copy_attack",
      "copy_bench_attack",
      "damage_target",
      "damage_response_order",
      "h",
      "dream",
      "borrow",
      "reroll",
    ].includes(t.kind);
    const validTask = s.next.type === (interactive ? "decision" : "auto_continue");
    check("I06", validTask, "task responsibility");
  }
  const prev = f?.nodes[f.stepIndex - 1];
  const paused =
    t?.kind !== "effect" || (prev?.kind === "behavior" && s.behaviors?.get(prev.id)?.pauses);
  check("I26", paused, "locked text continuation");
  check("I28", !g.endTurn || !open, "turn end obligation");
}
function checkConditionValues(s: Position, check: InvariantCheck) {
  const validValues = seats.every((a) =>
    board(s.players[a]).every((y) => {
      const { poison, burn, exclusive: x } = y.conditions;
      return [
        poison?.counters,
        burn?.counters,
        x?.kind === "confusion" ? x.selfDamageCounters : undefined,
        x?.kind === "sleep" ? x.coinsRequired : undefined,
        x?.kind === "sleep" ? x.headsRequired : undefined,
      ].every((n) => n === undefined || (Number.isSafeInteger(n) && n >= 0));
    }),
  );
  check("I04", validValues, "condition parameters");
}
function checkDeadline(s: Position, check: InvariantCheck) {
  const deadlines = s.modifiers.every(
    (m) =>
      !m.duration.startsWith("until_end") ||
      (!!m.expires &&
        seats.includes(m.expires.seat) &&
        Number.isSafeInteger(m.expires.turn) &&
        m.expires.turn >= s.players[m.expires.seat].personalTurns),
  );
  check("I09", deadlines, "semantic deadline");
}
export function checkFrameTasks(s: Position, check: InvariantCheck) {
  const g = s.progress,
    t = g.task,
    p = s.players[s.current];
  checkTrainer(s, check);
  checkLoan(s, check);
  checkH(s, check);
  const waiting =
    t?.kind !== "batch" ||
    (p.attached &&
      s.triggers.length === 1 &&
      s.triggers.every((x) =>
        board(p).some((y) => y.id === x.entityId && y.attachments.some((a) => a.card === x.card)),
      ));
  check("I19", waiting, "partial attachment responses");
  if (t?.kind === "effect_counters")
    check(
      "I31",
      t.count === 2 &&
        board(p).some(
          (y) =>
            y.id === t.target &&
            remainingHP(s, y) > 20 &&
            y.attachments.at(-1)?.role === "basic_energy",
        ),
      "mandatory consequence",
    );
}
function checkTrainer(s: Position, check: InvariantCheck) {
  const t = s.progress.task;
  if (t?.kind !== "check") return;
  const ready = s.window === "M" && !s.staging.length && !s.stack.length;
  check("I17", ready && t.card && attemptedTrainer(s, t.action) === t.card, "locked trainer");
}
function checkLoan(s: Position, check: InvariantCheck) {
  const g = s.progress,
    t = g.task;
  const b = g.borrowed;
  check("I18", t?.kind !== "loan" || !!b, "borrowed text source");
  if (!b) return;
  const index = s.stack.findIndex((f) => f.frameId === b.parent);
  const child = s.stack[index + 1];
  const valid = index >= 0 && child?.parentFrameId === b.parent && child.frameId !== b.parent;
  check("I18", valid && !!s.instances[b.card], "borrowed text parent and child");
}
function checkH(s: Position, check: InvariantCheck) {
  const t = s.progress.task,
    f = s.stack.at(-1),
    node = f?.nodes[f.stepIndex],
    p = s.players[s.current];
  const resetting =
    !!s.progress.reset ===
    !!(
      t?.kind === "effect" &&
      node?.kind === "behavior" &&
      s.behaviors?.get(node.id)?.restoresPrizes &&
      p.prizes.every((x) => !x.card)
    );
  check("I30", resetting, "reset obligation");
  const awaitingPrize =
    !(t?.kind === "h" || t?.kind === "dream") ||
    (s.window === "H" &&
      s.staging.length > 0 &&
      s.staging.every(
        (x) =>
          x.purpose === "prize_h_window" &&
          x.slot !== undefined &&
          s.players[x.owner].prizes[x.slot]?.card === null,
      ));
  check("I30", awaitingPrize, "prize batch");
}
