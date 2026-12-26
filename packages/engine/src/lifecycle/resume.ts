import {
  type EngineTx,
  attachmentOps,
  boardOps,
  combatOps,
  flowOps,
  prizeOps,
  zonesOps,
} from "../effects/operations.js";
import { other, type SeatId } from "../domain/content.js";
import type { Decision } from "../state/model.js";
import { branch } from "../effects/interpreter.js";
import { resolve, finishAttack, hit } from "./resolution.js";
import { energyIndices } from "../modifiers/rules.js";
import { attack, copyAttack, afterCoin } from "./attack.js";
import { checkpoint, endTurn, settle } from "./turn.js";
import { board } from "../state/queries.js";
import type { Task } from "../resolution/progress.js";
function resumeRps(
  tx: EngineTx,
  t: Extract<Task, { kind: "rps" }>,
  answers: Partial<Record<SeatId, Decision>>,
  seat: SeatId,
) {
  const { A, B } = answers;
  if (A?.kind !== "rps" || B?.kind !== "rps") throw Error("missing signs");
  const winner = flowOps.revealSigns(tx, t.round, A.sign, B.sign);
  if (!winner) {
    flowOps.request(tx, { ...t, round: t.round + 1 });
    return true;
  }
  if (t.reward === "damage") {
    hit(tx, t.move!, winner === seat ? 120 : 60);
    return true;
  }
  if (winner === seat) {
    if (t.reward === "draw") zonesOps.draw(tx, seat, "effect", 2);
    else flowOps.lock(tx, "protection");
  }
  return false;
}
export function afterEffect(tx: EngineTx) {
  if (tx.s.progress.task || tx.s.progress.interrupted) return;
  if (tx.s.stack.length) return resolve(tx);
  flowOps.effectCheckpoint(tx);
  checkpoint(tx);
}
function resumeAttack(tx: EngineTx, t: Task, d: Decision | undefined, seat: SeatId, i: number) {
  const s = tx.s,
    opp = other(seat);
  switch (t.kind) {
    case "damage_response_order":
      if (d?.kind !== "choose_order") throw Error("missing response order");
      combatOps.orderDamageResponses(tx, d.order);
      return finishAttack(tx);
    case "second":
      if (!i) return endTurn(tx);
      return attack(tx, t.moves[i - 1]!);
    case "copy_attack":
    case "copy_bench_attack":
      return copyAttack(tx, t.move, i);
    case "switch": {
      if (!boardOps.swap(tx, opp, i, t.seat === opp ? "active" : "bench", { source: "attack" }))
        return finishAttack(tx);
      if (
        boardOps.interrupt(tx, { kind: "damage", move: t.move, target: s.players[opp].active!.id })
      )
        return;
      if (s.config.rules.granular)
        return flowOps.pause(tx, {
          kind: "damage",
          move: t.move,
          target: s.players[opp].active!.id,
        });
      return hit(tx, t.move);
    }
    case "damage_target":
      if (d?.kind !== "select_target") throw Error("missing damage recipient");
      return hit(tx, t.move, t.base, [...(t.chosen ?? []), Number(d.target.split("-").at(-1))]);
    case "damage":
      return hit(tx, t.move);
    default:
      return resumeFrame(tx);
  }
}
function resumeEffect(tx: EngineTx, t: Task, d: Decision | undefined, seat: SeatId, i: number) {
  const s = tx.s,
    p = s.players[seat];
  switch (t.kind) {
    case "effect_counters": {
      const e = board(p).find((x) => x.id === t.target)!;
      combatOps.countersOn(tx, seat, e, t.count);
      return afterEffect(tx);
    }
    case "batch":
      flowOps.drain(tx);
      return afterEffect(tx);
    case "check":
      flowOps.trainerAttempt(tx, t.action, t.passed);
      if (t.passed !== false) afterEffect(tx);
      return;
    case "borrow":
      flowOps.borrow(tx, t, i);
      if (s.progress.borrowed && s.stack.at(-1)?.nodes.length && s.config.rules.granular)
        return flowOps.pause(tx, { kind: "loan" });
      return resolve(tx);
    case "h":
    case "dream":
      if (!prizeOps.prizeWindow(tx, i, t.kind === "dream")) settle(tx);
      return;
    case "loan":
    case "effect":
      return resolve(tx);
    default:
      return resumeAttack(tx, t, d, seat, i);
  }
}
export function resume(tx: EngineTx, answers: Partial<Record<SeatId, Decision>> = {}) {
  const s = tx.s,
    t = flowOps.takeTask(tx),
    seat = s.stack.at(-1)?.controller ?? s.current,
    p = s.players[seat];
  const d = answers.A ?? answers.B,
    i = d?.kind === "resolve" ? d.index : 0;
  switch (t.kind) {
    case "designation":
      flowOps.designate(tx, i);
      break;
    case "discard_energy":
      attachmentOps.detach(tx, p.active!, energyIndices(s)[i]!);
      break;
    case "checkup":
      if (!flowOps.checkup(tx, t)) checkpoint(tx);
      return;
    case "survive": {
      const e = board(s.players[t.seat]).find((x) => x.id === t.target)!;
      attachmentOps.detach(
        tx,
        e,
        e.attachments.findIndex((a) => a.id === t.tool),
      );
      return checkpoint(tx);
    }
    case "confusion":
      flowOps.closeChain(tx);
      combatOps.counters(tx, seat, t.count);
      flowOps.setWindow(tx, "A7");
      return checkpoint(tx);
    case "rps":
      if (resumeRps(tx, t, answers, seat)) return;
      break;
    case "reroll":
      if (!flowOps.coins(tx, !!i)) return;
      break;
    case "coins":
      if (!flowOps.coins(tx)) return;
      break;
    default:
      return resumeEffect(tx, t, d, seat, i);
  }
  resumeFrame(tx);
}
function resumeFrame(tx: EngineTx) {
  const s = tx.s;
  if (s.progress.failureMove) return afterCoin(tx, s.progress.failureMove);
  const f = s.stack.at(-1);
  if (f?.nodes[f.stepIndex]?.kind === "random_branch") {
    branch(tx);
    return resolve(tx);
  }
  flowOps.complete(tx, { actualCount: 1, executed: true, visibleChange: true, blocked: false });
  resolve(tx);
}
