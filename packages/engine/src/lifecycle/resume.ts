import { other, type SeatId } from "../domain/content.js";
import type { Mutation } from "../effects/mutate.js";
import type { Decision } from "../state/model.js";
import { checkpoint, settle } from "../checkpoints/knockout.js";
import { resolve, finishAttack, branch } from "../effects/interpreter.js";
import { energyIndices } from "../modifiers/rules.js";
import { attack, copyAttack, hit, afterCoin } from "./attack.js";
import { endTurn } from "./turn.js";
import { board } from "../state/queries.js";
import type { Task } from "../resolution/progress.js";
function resumeRps(
  m: Mutation,
  t: Extract<Task, { kind: "rps" }>,
  answers: Partial<Record<SeatId, Decision>>,
  seat: SeatId,
) {
  const { A, B } = answers;
  if (A?.kind !== "rps" || B?.kind !== "rps") throw Error("missing signs");
  const winner = m.revealSigns(t.round, A.sign, B.sign);
  if (!winner) {
    m.request({ ...t, round: t.round + 1 });
    return true;
  }
  if (t.reward === "damage") {
    hit(m, t.move!, winner === seat ? 120 : 60);
    return true;
  }
  if (winner === seat) {
    if (t.reward === "draw") m.draw(seat, "effect", 2);
    else m.lock("protection");
  }
  return false;
}
export function afterEffect(m: Mutation) {
  if (m.s.progress.task || m.s.progress.interrupted) return;
  if (m.s.stack.length) return resolve(m);
  m.effectCheckpoint();
  checkpoint(m);
}
function resumeAttack(m: Mutation, t: Task, d: Decision | undefined, seat: SeatId, i: number) {
  const s = m.s,
    opp = other(seat);
  switch (t.kind) {
    case "damage_response_order":
      if (d?.kind !== "choose_order") throw Error("missing response order");
      m.orderDamageResponses(d.order);
      return finishAttack(m);
    case "second":
      if (!i) return endTurn(m);
      return attack(m, t.moves[i - 1]!);
    case "copy_attack":
    case "copy_bench_attack":
      return copyAttack(m, t.move, i);
    case "switch": {
      if (!m.swap(opp, i, t.seat === opp ? "active" : "bench", "attack")) return finishAttack(m);
      if (m.interrupt({ kind: "damage", move: t.move, target: s.players[opp].active!.id })) return;
      if (s.config.rules.granular)
        return m.pause({ kind: "damage", move: t.move, target: s.players[opp].active!.id });
      return hit(m, t.move);
    }
    case "damage_target":
      if (d?.kind !== "select_target") throw Error("missing damage recipient");
      return hit(m, t.move, t.base, [...(t.chosen ?? []), Number(d.target.split("-").at(-1))]);
    case "damage":
      return hit(m, t.move);
    default:
      return resumeFrame(m);
  }
}
function resumeEffect(m: Mutation, t: Task, d: Decision | undefined, seat: SeatId, i: number) {
  const s = m.s,
    p = s.players[seat];
  switch (t.kind) {
    case "embrace": {
      const e = board(p).find((x) => x.id === t.target)!;
      m.countersOn(seat, e, t.count);
      return afterEffect(m);
    }
    case "batch":
      m.drain();
      return afterEffect(m);
    case "check":
      m.trainerAttempt(t.action, t.passed);
      if (t.passed !== false) afterEffect(m);
      return;
    case "borrow":
      m.borrow(t, i);
      if (s.progress.borrowed && s.stack.at(-1)?.nodes.length && s.config.rules.granular)
        return m.pause({ kind: "loan" });
      return resolve(m);
    case "h":
    case "dream":
      if (!m.prizeWindow(i, t.kind === "dream")) settle(m);
      return;
    case "loan":
    case "effect":
      return resolve(m);
    default:
      return resumeAttack(m, t, d, seat, i);
  }
}
export function resume(m: Mutation, answers: Partial<Record<SeatId, Decision>> = {}) {
  const s = m.s,
    t = m.takeTask(),
    seat = s.stack.at(-1)?.controller ?? s.current,
    p = s.players[seat];
  const d = answers.A ?? answers.B,
    i = d?.kind === "resolve" ? d.index : 0;
  switch (t.kind) {
    case "designation":
      m.designate(i);
      break;
    case "discard_energy":
      m.detach(p.active!, energyIndices(s)[i]!);
      break;
    case "checkup":
      if (!m.checkup(t)) checkpoint(m);
      return;
    case "survive": {
      const e = board(s.players[t.seat]).find((x) => x.id === t.target)!;
      m.detach(
        e,
        e.attachments.findIndex((a) => a.id === t.tool),
      );
      return checkpoint(m);
    }
    case "confusion":
      m.closeChain();
      m.counters(seat, t.count);
      m.window("A7");
      return checkpoint(m);
    case "rps":
      if (resumeRps(m, t, answers, seat)) return;
      break;
    case "reroll":
      if (!m.coins(!!i)) return;
      break;
    case "coins":
      if (!m.coins()) return;
      break;
    default:
      return resumeEffect(m, t, d, seat, i);
  }
  resumeFrame(m);
}
function resumeFrame(m: Mutation) {
  const s = m.s;
  if (s.progress.failureMove) return afterCoin(m, s.progress.failureMove);
  const f = s.stack.at(-1);
  if (f?.nodes[f.stepIndex]?.kind === "random_branch") {
    branch(m);
    return resolve(m);
  }
  m.complete({ actualCount: 1, executed: true, visibleChange: true, blocked: false });
  resolve(m);
}
