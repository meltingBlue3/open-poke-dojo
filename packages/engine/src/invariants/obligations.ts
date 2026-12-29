import type { InvariantCheck } from "../state/evidence.js";
import { validTimedModifier } from "../modifiers/active.js";
import { seats } from "../domain/content.js";
import { board, attemptedTrainer, remainingHP } from "../state/queries.js";
import { canonical, type Position } from "../state/model.js";
import type { ResolutionFrame } from "../resolution/frame.js";
import { isDeferred } from "../triggers/queue.js";

export function checkObligations(s: Position, check: InvariantCheck) {
  const g = s.progress,
    t = g.task,
    open = s.next.type === "action",
    f = s.stack.at(-1);
  checkConditionValues(s, check);
  checkDeadline(s, check);
  if (s.window === "Z")
    check("I06", s.checkpointOrigin === "end_turn" && !!g.ending, "turn end timing");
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
  check("I09", deadlines && s.modifiers.every(validTimedModifier), "semantic deadline");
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
      s.triggers.filter((t) => !isDeferred(t)).length === 1 &&
      s.triggers
        .filter((t) => !isDeferred(t))
        .every((x) =>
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

export function validMovementReaction(s: Position, f: ResolutionFrame) {
  const r = f.reaction!;
  return (
    s.window === "K" &&
    f.returnTarget === "checkpoint" &&
    f.iterationTarget === r.entity &&
    validReactionWitness(s, f, r) &&
    f.sourceCards.length === 1 &&
    s.instances[f.sourceCards[0]!]?.owner === f.controller
  );
}
function validReactionWitness(
  s: Position,
  f: ResolutionFrame,
  r: NonNullable<ResolutionFrame["reaction"]>,
) {
  if ("usage" in r) {
    const t = s.triggers[0];
    return (
      f.controller === s.current &&
      s.players[s.current].entityAbilityUsed.includes(r.usage) === (r.committed ?? false) &&
      t?.type === "moved_active" &&
      t.entityId === r.entity &&
      Array.isArray(t.offered) &&
      t.offered.every((id) => typeof id === "string" && id.startsWith(r.entity + "/")) &&
      t.offered.at(-1) === r.usage &&
      new Set(t.offered).size === t.offered.length &&
      s.instances[t.card]?.owner === f.controller
    );
  }
  return !!s.instances[r.attachment.card] && !!r.attachment.form;
}

export function validReactionChild(s: Position, f: ResolutionFrame, i: number) {
  const parent = s.stack[i - 1]!;
  const n = parent.nodes[parent.stepIndex];
  const same = (nodes: ResolutionFrame["nodes"]) => canonical(f.nodes) === canonical(nodes);
  switch (n?.kind) {
    case "sequence":
      return validReactionSequence(parent, f, n);
    case "optional":
      return same(n.nodes) && f.iterationTarget === parent.iterationTarget;
    case "choose":
      return n.orderAll
        ? canonical(n.branches.map((nodes) => canonical({ kind: "sequence", nodes })).sort()) ===
            canonical(f.nodes.map(canonical).sort())
        : n.branches.some(same);
    case "conditional":
      return same(n.then) || same(n.otherwise ?? []);
    case "dependent":
      return same(parent.locals[n.step]?.executed ? n.nodes : []);
    case "random_branch":
      return same(n.heads) || same(n.tails);
    default:
      return false;
  }
}

function validReactionSequence(
  parent: ResolutionFrame,
  f: ResolutionFrame,
  n: Extract<ResolutionFrame["nodes"][number], { kind: "sequence" }>,
) {
  return n.forEach || n.repeat
    ? (!n.repeat || f.nodes.length === n.repeat) &&
        f.nodes.every(
          (node) => node.kind === "sequence" && canonical(node.nodes) === canonical(n.nodes),
        )
    : canonical(f.nodes) === canonical(n.nodes) &&
        f.iterationTarget === (n.iterationTarget ?? parent.iterationTarget);
}
