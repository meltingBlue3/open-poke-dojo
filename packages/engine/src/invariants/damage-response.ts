import {
  hostResponses,
  frameResponse,
  responseNodes,
  validTurnEndOrder,
} from "../damage/responses.js";
import type { DamageResponse } from "../resolution/progress.js";
import { damageResponseTarget } from "../modifiers/active.js";

import type { ResolutionFrame } from "../resolution/frame.js";
import { other, seats, type SeatId } from "../domain/content.js";
import { canonical, type MatchState, type Position } from "../state/model.js";
import { basics, board, definition } from "../state/queries.js";
import { isPendingMainSource } from "../choices/main-source.js";
import { validateStepState } from "../effects/handlers/registry.js";
import { actor } from "../modifiers/rules.js";
import { promptFor, allowed } from "../legality/queries.js";
import type { InvariantCheck } from "../state/evidence.js";
import { validMovementReaction, validReactionChild } from "./obligations.js";
import type { PlayerPrompt } from "../state/model.js";

export function validFrameController(s: Position, frame: ResolutionFrame) {
  const root = s.stack[0];
  if (root && (root.reaction || s.window === "Z")) return frame.controller === root.controller;
  const reply = s.window === "A6" || s.window === "K";
  return frame.controller === (reply ? other(s.current) : s.current);
}
function validResponseSource(s: MatchState, response: DamageResponse | undefined) {
  if (!response) return false;
  const { card, script } = response;
  const attack = s.events.findLastIndex((event) => event.type === "attack");
  return (
    attack >= 0 &&
    s.instances[card]?.owner === other(s.current) &&
    !!responseNodes(s, response)?.length &&
    s.events
      .slice(attack + 1)
      .some(
        (event) =>
          event.type === "damage" &&
          event.seat !== s.current &&
          (script !== undefined || event.bench === undefined) &&
          event.trace.D6 > 0 &&
          event.responses?.some((x) => canonical(x) === canonical(response)),
      )
  );
}
export function validDamageResponseQueue(s: MatchState) {
  const queue = s.progress.damageResponses;
  if (s.window === "A6" && s.stack[0] && !validResponseSource(s, frameResponse(s, s.stack[0])))
    return false;
  return (
    !queue ||
    (["A5", "A6"].includes(s.window) &&
      queue.length > 0 &&
      new Set(queue.map((x) => canonical(x))).size === queue.length &&
      queue.every((card) => validResponseSource(s, card)))
  );
}
export function validAttackFrameTarget(s: Position, frame: ResolutionFrame) {
  if (s.window === "A4") return frame.returnTarget === "A4";
  if (s.window === "A5") return frame.returnTarget === "A6";
  return s.window === "A6" && validDamageResponseFrame(s, frame);
}
function validDamageResponseFrame(s: Position, frame: ResolutionFrame) {
  const response = frameResponse(s, frame);
  if (!response) return false;
  return (
    frame.returnTarget === "A7" &&
    frame.sourceCards.length === 1 &&
    s.instances[frame.sourceCards[0]!]?.owner === other(s.current) &&
    canonical(frame.nodes) === canonical(responseNodes(s, response)) &&
    frame.iterationTarget === damageResponseTarget(s, frame.sourceCards[0]!)
  );
}
const natural = (n: number) => Number.isSafeInteger(n) && n >= 0;
export function checkAttackEvidence(s: MatchState, check: InvariantCheck) {
  const { events } = s;
  const recipients: MatchState["attackDamaged"] = [];
  let attackingSeat: MatchState["current"] | undefined;
  const earned: MatchState["pendingPrizes"] = [],
    taken = { A: 0, B: 0 };
  events.forEach((e, index) => {
    if (e.type === "attack") attackingSeat = e.seat;
    if (e.type === "damage" && e.trace.D6 > 0 && e.seat !== attackingSeat)
      recipients.push(e.target);
    if (e.type === "attackDamageRecipients") {
      check("I07", canonical(e.targets) === canonical(recipients), "A6 damage recipients");
      recipients.length = 0;
    }
    if (e.type === "knockout") {
      const confirmed =
        natural(e.prizes) && e.knockoutId === index && s.instances[e.card]?.owner === e.seat;
      check("I07", confirmed, "confirmed knockout");
      for (let n = 0; n < Math.min(60, e.prizes); n++)
        earned.push({ seat: other(e.seat), knockoutId: index, isBonus: false });
    }
    if (e.type === "bonusPrize") earned.unshift({ seat: e.seat, knockoutId: index, isBonus: true });
    if (e.type === "prizeCapped") {
      const i = earned.findIndex((x) => x.knockoutId === e.knockoutId && x.seat === e.seat);
      const excess = i >= 0 && earned.filter((x) => x.seat === e.seat).length > 6 - taken[e.seat];
      check("I07", excess, "excess prize");
      if (i >= 0) earned.splice(i, 1);
    }
    if (e.type === "prize" || e.type === "prizeDiscarded") taken[e.seat]++;
    if (e.type === "prize") {
      const due = earned.shift();
      check("I07", due?.seat === e.seat && due.knockoutId === e.knockoutId, "prize entitlement");
    }
  });
  check("I07", canonical(recipients) === canonical(s.attackDamaged), "pending A4 damage");
  check("I07", canonical(earned) === canonical(s.pendingPrizes), "pending prizes");
}
function validMainFrame(s: Position, f: ResolutionFrame) {
  return (
    s.window === "M" &&
    f.returnTarget === "M" &&
    f.sourceCards.length > 0 &&
    new Set(f.sourceCards).size === f.sourceCards.length &&
    f.sourceCards.every(
      (card) =>
        isPendingMainSource(s, f, card) ||
        board(s.players[f.controller]).some(
          (e) => e.layers.at(-1)?.card === card || e.attachments.some((a) => a.card === card),
        ) ||
        (s.stadium?.card === card && s.players[f.controller].stadiumUsed === true) ||
        s.staging.some((x) => x.card === card && x.frameId === f.frameId) ||
        f.disposedSources.some((x) => x.card === card),
    )
  );
}
function validFrameReturn(s: Position, f: ResolutionFrame, i: number) {
  if (s.window === "K" || s.window === "Z") {
    if (i)
      return (
        f.returnTarget === "parent" &&
        (s.stack[0]?.reaction ? validReactionChild(s, f, i) : validResponseChild(s, f, i))
      );
    if (f.reaction) return validMovementReaction(s, f);
    if (f.iterationTarget || f.remainingIterationTargets) return false;
    const ordered = s.window === "Z" ? validTurnEndOrder(s, f) : undefined;
    if (ordered !== undefined) return ordered;
    const plan = hostResponses(s, f.controller);
    return (
      !!plan &&
      f.returnTarget === plan.to &&
      canonical(f.sourceCards) === canonical(plan.cards) &&
      canonical(f.nodes) === canonical(plan.nodes)
    );
  }
  return i
    ? f.returnTarget === "parent"
    : s.window.startsWith("A")
      ? validAttackFrameTarget(s, f)
      : validMainFrame(s, f);
}
function validResponseChild(s: Position, f: ResolutionFrame, i: number) {
  const parent = s.stack[i - 1]!,
    n = parent.nodes[parent.stepIndex];
  if (n?.kind === "sequence")
    return (
      f.iterationTarget === n.iterationTarget &&
      canonical(f.remainingIterationTargets) === canonical(n.remainingIterationTargets) &&
      canonical(f.nodes) === canonical(n.nodes)
    );
  if (n?.kind !== "choose" || !n.orderAll || f.iterationTarget || f.remainingIterationTargets)
    return false;
  const ordered = n.branches.map((nodes) => ({ kind: "sequence", nodes }));
  return canonical(ordered.map(canonical).sort()) === canonical(f.nodes.map(canonical).sort());
}
function validDisposedSources(s: Position, f: ResolutionFrame, i: number) {
  return (
    new Set(f.disposedSources.map((x) => x.card)).size === f.disposedSources.length &&
    f.disposedSources.every(
      (x) =>
        !i &&
        (x.destination === "discard" || x.destination === "lost_zone") &&
        !s.staging.some((record) => record.card === x.card) &&
        f.sourceCards.includes(x.card) &&
        (x.destination === "lost_zone"
          ? s.players[f.controller].lostZone
          : s.players[f.controller].discard
        ).includes(x.card),
    )
  );
}
function validFrame(s: Position, f: ResolutionFrame, i: number) {
  const task = s.progress.task,
    { next } = s;
  return (
    (next.type === "decision" || (!!task && next.type === "auto_continue")) &&
    f.window === s.window &&
    validFrameController(s, f) &&
    f.parentFrameId === (s.stack[i - 1]?.frameId ?? null) &&
    f.frameId ===
      (i ? s.stack[i - 1]!.frameId + "." + s.stack[i - 1]!.stepIndex : f.rootActionId) &&
    canonical(f.sourceCards) === canonical(s.stack[0]!.sourceCards) &&
    f.rootActionId === s.stack[0]?.rootActionId &&
    validDisposedSources(s, f, i) &&
    validateStepState(s, f) &&
    f.stepIndex === f.locals.length &&
    (!!f.nodes[f.stepIndex] || task?.kind === "effect") &&
    validFrameReturn(s, f, i)
  );
}
function validContinuation(s: Position) {
  const { next } = s,
    task = s.progress.task;
  switch (next.type) {
    case "action":
      return (
        s.window === "M" && next.seat === s.current && !!s.players.A.active && !!s.players.B.active
      );
    case "auto_continue":
      return !!task || (s.window === "S2" && !s.turn);
    case "decision":
      return (
        !!task ||
        !!s.progress.interrupted ||
        !!s.stack.length ||
        ["S0", "S4", "S5", "K", "H"].includes(s.window)
      );
    case "ended":
      return s.window === "ended";
  }
}
export function checkContinuation(s: Position, check: InvariantCheck) {
  const task = s.progress.task;
  const canResume =
    s.staging.every(
      (x) =>
        (x.purpose === "prize_h_window" &&
          (task?.kind === "h" ||
            task?.kind === "dream" ||
            (s.window === "H" && s.pendingPrizes.length > 0))) ||
        (x.purpose === "in_use_trainer" &&
          s.stack.some(
            (f) =>
              f.frameId === x.frameId &&
              f.sourceCards.includes(x.card) &&
              f.controller === x.owner &&
              definition(s, x.card).category === "trainer",
          )),
    ) &&
    s.stack.every((f, i) => validFrame(s, f, i)) &&
    validContinuation(s);
  check("I06", canResume, "continuation");
}
function partialDecision(s: MatchState, i: number) {
  const payload = s.inputs[i]?.payload;
  return (
    payload?.type === "decision" &&
    ["placement", "rps"].includes(payload.decision.kind) &&
    s.receipts[i]?.eventEnd === s.receipts[i - 1]?.eventEnd
  );
}
function expectedSeats(s: Position, owner: SeatId | undefined) {
  const task = s.progress.task;
  if (s.pendingOverflows.length) return [s.pendingOverflows[0]!.seat];
  if (task) return task.kind === "rps" ? seats : [actor(s, task)];
  if (s.stack.length) return [s.stack.at(-1)!.actor];
  if (s.window === "S4") return seats.filter((a) => !s.players[a].active && basics(s, a).length);
  if (s.window === "S0") return [s.choiceHolder];
  if (s.window === "S5") return seats.filter((a) => s.players[a].mulliganBonusMax > 0);
  return [s.pendingPrizes[0]?.seat ?? owner];
}
function validSetupPrompt(s: Position, p: PlayerPrompt) {
  switch (p.kind) {
    case "order":
      return s.window === "S0" && p.seat === s.choiceHolder;
    case "placement":
      return s.window === "S4" && !s.players[p.seat].active && p.options.length > 0;
    case "bonus":
    case "supplement":
      return s.window === "S5" && s.players[p.seat].mulliganBonusMax > 0;
    default:
      return undefined;
  }
}
function promptEligible(s: Position, p: PlayerPrompt, owner: SeatId | undefined) {
  const setup = validSetupPrompt(s, p);
  if (setup !== undefined) return setup;
  const task = s.progress.task;
  switch (p.kind) {
    case "rps":
      return task?.kind === "rps";
    case "resolve":
      return !!task && task.kind !== "rps" && task.kind !== "damage_target";
    case "select_target":
      return task?.kind === "damage_target" || !!s.stack.length;
    default:
      return !!s.stack.length || task?.kind === "damage_response_order";
    case "overflow":
      return s.pendingOverflows[0]?.seat === p.seat;
    case "prize":
      return s.pendingPrizes[0]?.seat === p.seat && p.options.length > 0;
    case "promote":
      return !s.pendingPrizes.length && p.seat === owner;
  }
}
export function checkCurrentPrompt(s: Position, check: InvariantCheck) {
  const { next } = s;
  if (next.type !== "decision") return;
  const g = next.group;
  const nextSeat = s.extraTurnQueue[0] ?? other(s.current);
  const owner = [nextSeat, other(nextSeat)].find(
    (a) => !s.players[a].active && s.players[a].bench.length,
  );
  const eligible = g.prompts.every((p) => promptEligible(s, p, owner));
  const authorized =
    eligible &&
    natural(g.opened) &&
    g.opened <= s.commitVersion &&
    canonical(expectedSeats(s, owner)) === canonical(g.prompts.map((p) => p.seat)) &&
    s.commitVersion - g.opened === Object.keys(g.sealed).length &&
    g.generation === s.generation &&
    new Set(g.prompts.map((p) => p.seat)).size === g.prompts.length &&
    g.prompts.some((p) => !g.sealed[p.seat]) &&
    g.prompts.every(
      (p) =>
        (p.min === undefined || (p.min <= p.max && p.min <= p.options.length)) &&
        p.generation === s.observerPromptSeq[p.seat] &&
        (!g.sealed[p.seat] || allowed(p, g.sealed[p.seat]!)),
    ) &&
    Object.keys(g.sealed).every((a) => g.prompts.some((p) => p.seat === a));
  check("I08", authorized, "prompt authority");
}
export function checkPromptGroup(s: MatchState, check: InvariantCheck) {
  if (s.next.type !== "decision") return;
  const g = s.next.group;
  for (const p of g.prompts)
    check("I08", canonical(p) === canonical(promptFor(s, p.seat, p.kind)), "prompt reconstruction");
  // A simultaneous placement group's first seal produces no rule facts.
  const partial = (i: number) => partialDecision(s, i);
  const generation =
    1 + s.inputs.filter((input, i) => input.payload.type === "decision" && !partial(i)).length;
  const opened = s.commitVersion - Number(partial(s.commitVersion - 1));
  check("I08", generation === s.generation && opened === g.opened, "reconstructed group");
  const answers = s.inputs.slice(g.opened);
  const sealed =
    answers.length === Object.keys(g.sealed).length &&
    answers.every(
      ({ actorSeat, payload }) =>
        payload.type === "decision" &&
        (actorSeat === "A" || actorSeat === "B") &&
        canonical(g.sealed[actorSeat]) === canonical(payload.decision),
    );
  check("I08", sealed, "sealed decisions");
}
