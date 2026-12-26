import { checkTarget } from "./protection.js";
import { other, type SeatId } from "../../domain/content.js";
import type { CardInstanceId } from "../../domain/identity.js";
import { clone, type Action, type HandSign } from "../../state/model.js";
import type { EffectNode } from "../../resolution/frame.js";
import { definition, board, top, attemptedTrainer, handRefs } from "../../state/queries.js";
import { turnUsage } from "../../usage/index.js";
import { type Task, outcome } from "../../resolution/progress.js";
import { ensureResolved, Unresolved, rewritten } from "../../modifiers/rules.js";
import { anchorModifier } from "../../modifiers/index.js";
import {
  type EngineTx,
  pause,
  complete,
  setWindow,
  flip,
  effectSeat,
  emit,
  pushFrame,
  ask,
  roll,
} from "./core.js";
import { interrupt, place } from "./board.js";
import { dynamic, trainer } from "./main-actions.js";
import { discard } from "./zones.js";
import { moveCards, takeForPlay } from "./movement.js";
import { handEnergyFrame, bind } from "./attachments.js";
import { drain } from "./reactions.js";

export {
  setWindow,
  ask,
  answer,
  prompt,
  pushFrame,
  popFrame,
  expandStep,
  complete,
  flip,
  beginCoins,
  coins,
  pause,
  request,
  setBehaviorStepState,
} from "./core.js";

export {
  power,
  dynamic,
  trainer,
  stageTrainer,
  dispose,
  recordAbilityUse,
} from "./main-actions.js";

export { survive, checkup } from "./checkup.js";

export { drain } from "./reactions.js";

export function start(tx: EngineTx) {
  setWindow(tx, "S0");
  tx.s.choiceHolder = roll(tx, "order") ? "A" : "B";
  emit(tx, { type: "choice", choiceHolder: tx.s.choiceHolder });
  ask(tx, "order", [tx.s.choiceHolder]);
}

export function pauseOpening(tx: EngineTx) {
  tx.s.next = { type: "auto_continue" };
}

export function order(tx: EngineTx, first: SeatId) {
  tx.s.progress.activeSince[other(first)] = ++tx.s.transitionSeq;
  tx.s.first = first;
  tx.s.current = first;
  emit(tx, { type: "order", first });
}

export function turn(tx: EngineTx, seat: SeatId) {
  const s = tx.s,
    p = s.players[seat];
  if (s.turn) s.previousTurn = { turn: s.turn, seat: s.current, knockouts: s.turnKnockouts };
  s.turnKnockouts = [];
  s.current = seat;
  s.turn++;
  p.personalTurns++;
  delete s.progress.supporter;
  delete s.progress.rerolled;
  delete s.progress.strike;
  Object.assign(p, turnUsage());
  delete p.stadiumUsed;
  delete s.progress.designated;
  ensureResolved(s);
  setWindow(tx, "T0");
}

export function main(tx: EngineTx) {
  if (tx.s.pendingOverflows.length) throw Error("unresolved overflow");
  setWindow(tx, "M");
  tx.s.next = { type: "action", seat: tx.s.current };
}

export function trainerAttempt(tx: EngineTx, action: Action, passed?: boolean) {
  const s = tx.s,
    seat = s.current;
  if (passed === undefined) {
    passed = flip(tx, "trainer-check");
    if (s.config.rules.granular) {
      pause(tx, { kind: "check", action, card: attemptedTrainer(s, action)!, passed });
      return;
    }
  }
  emit(tx, { type: "trainerCheck", seat, passed });
  if (!passed) {
    moveCards(tx, {
      seat,
      cards: [attemptedTrainer(s, action)!],
      from: "hand",
      to: "discard",
      cause: "play",
    });
    main(tx);
    return;
  }
  if (action.kind === "trainer") trainer(tx, action.cards, true);
  else if (action.kind === "stadium" || action.kind === "tool" || action.kind === "evolve")
    dynamic(tx, action);
  else if (action.kind === "play") place(tx, seat, [action.card]);
}

export function effectCheckpoint(tx: EngineTx) {
  tx.s.checkpointOrigin = "effect";
}

export function modify(tx: EngineTx, n: Extract<EffectNode, { kind: "modifier" }>) {
  const s = tx.s,
    owner = effectSeat(tx),
    seat = n.side === "self" ? owner : other(owner),
    frame = s.stack.at(-1)!;
  if (n.modifier.scope === "entity" && seat !== owner) {
    const denied = checkTarget(tx, s.players[seat].active!);
    if (denied) return denied;
  }
  const id = frame.frameId + ":" + frame.stepIndex + ":" + s.modifiers.length;
  const sourceCardId = frame.sourceCards[0]!,
    source = board(s.players[owner]).find((e) => top(e) === sourceCardId);
  s.modifiers.push(
    anchorModifier(s, {
      ...clone(n.modifier),
      owner,
      id,
      ...(n.modifier.scope === "global" ? {} : { seat }),
      sourceCardId,
      ...(source ? { sourceEntityId: source.id } : {}),
      ...(n.modifier.scope === "entity" ? { target: s.players[seat].active!.id } : {}),
      attackApplied: s.window === "A5",
    }),
  );
}

export function expire(tx: EngineTx) {
  const s = tx.s;
  s.modifiers = s.modifiers.filter(
    (m) => m.expires?.seat !== s.current || m.expires.turn > s.players[s.current].personalTurns,
  );
}

export function queueExtra(tx: EngineTx) {
  tx.s.extraTurnQueue.push(effectSeat(tx));
}

export function nextTurn(tx: EngineTx) {
  return tx.s.extraTurnQueue.shift() ?? other(tx.s.current);
}

export function copyAttack(tx: EngineTx, source: CardInstanceId, slot: string) {
  tx.s.progress.strike!.copied = { source, slot };
  emit(tx, { type: "attackCopied", seat: tx.s.current, attack: slot, card: source });
}

export function closeChain(tx: EngineTx) {
  delete tx.s.progress.strike;
}

export function batch(tx: EngineTx, cards: string[], target: number) {
  const s = tx.s,
    p = s.players[s.current],
    host = board(p)[target]!,
    refs = handRefs(s, s.current);
  const ids = cards.map((x) => p.hand[refs.indexOf(x)]!);
  if (handEnergyFrame(tx, ids, host)) return;
  takeForPlay(tx, s.current, "hand", ids);
  p.attached = true;
  emit(tx, { type: "attach", seat: s.current, card: ids[0]! });
  emit(tx, { type: "attachBatch", seat: s.current, target: host.id, members: ids });
  for (const id of ids) bind(tx, id, host, "hand", "batch");
  drain(tx, 1);
  if (s.triggers.length && interrupt(tx, { kind: "batch" })) return;
  if (s.triggers.length && s.config.rules.granular) pause(tx, { kind: "batch" });
  else drain(tx);
}

export function lock(
  tx: EngineTx,
  kind: "trainer" | "protection" | "survival" | "tails" | "hand" | "trainer_hand",
) {
  const s = tx.s,
    seat = other(effectSeat(tx));
  s.progress.locks[kind] = {
    seat,
    turn: s.players[seat].personalTurns + 1,
    ...(kind === "trainer" || kind === "tails" || kind === "hand" || kind === "trainer_hand"
      ? {}
      : { target: s.players[effectSeat(tx)].active!.id }),
  };
}

export function designate(tx: EngineTx, i: number) {
  if (i !== 2) tx.s.progress.designated = i === 0;
}

export function failure(tx: EngineTx, id?: string) {
  if (id) tx.s.progress.failureMove = id;
  else delete tx.s.progress.failureMove;
}

export function endCause(tx: EngineTx) {
  const g = tx.s.progress;
  g.ending =
    g.endTurn === "ability" ? "ability" : g.endTurn ? "supporter" : g.strike ? "attack" : "pass";
  delete g.endTurn;
}

export function restoreTask(tx: EngineTx) {
  const g = tx.s.progress;
  g.task = g.interrupted!;
  delete g.interrupted;
}

export function requireEnd(tx: EngineTx, required: boolean) {
  if (required) tx.s.progress.endTurn = true;
}

export function releaseBorrow(tx: EngineTx) {
  delete tx.s.progress.borrowed;
}

export function borrow(tx: EngineTx, t: Extract<Task, { kind: "borrow" }>, index: number) {
  const s = tx.s,
    card = t.cards[index - 1],
    f = s.stack.at(-1)!;
  if (!card) {
    complete(tx, { actualCount: 0, executed: false, visibleChange: false, blocked: false });
    return;
  }
  if (t.from === "own_hand") {
    discard(tx, [card]);
    if (!s.players[effectSeat(tx)].discard.includes(card)) {
      complete(tx, { actualCount: 0, executed: false, visibleChange: true, blocked: true });
      return;
    }
  }
  const d = definition(s, card),
    text = t.from === "rival_hand" ? rewritten(s, other(effectSeat(tx)), d) : d;
  if (text.category !== "trainer") throw Error("invalid loan");
  if (
    s.progress.borrowed ||
    text.effect.some((n) => n.kind === "behavior" && s.behaviors?.get(n.id)?.borrowable === false)
  )
    throw new Unresolved("nested supporter");
  s.progress.borrowed = { card, from: t.from, parent: f.frameId };
  pushFrame(tx, text.effect, f.sourceCards, "parent");
}

export function takeTask(tx: EngineTx) {
  const t = tx.s.progress.task!;
  tx.s.progress.task = null;
  return t;
}

export function revealSigns(tx: EngineTx, round: number, A: HandSign, B: HandSign) {
  const winner = outcome(A, B);
  tx.journal.signs.push({ round, A, B, winner });
  emit(tx, { type: "rpsReveal", round, winner });
  return winner;
}

export function acceptNamedTrigger(tx: EngineTx, group: string) {
  tx.s.players[effectSeat(tx)].namedAbilityUsed.push(group);
}
