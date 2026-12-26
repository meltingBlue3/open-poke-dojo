import {
  type EngineTx,
  attachmentOps,
  boardOps,
  flowOps,
  prizeOps,
} from "../effects/operations.js";
import { executeBehaviorMainAction } from "../behaviors/mutation.js";
import { resume, afterEffect } from "../lifecycle/resume.js";
import {
  conflict as findConflict,
  diagnostic as rulingDiagnostic,
  Unresolved,
  boardAbilities,
  trainerLocked,
} from "../modifiers/rules.js";
import { BUILTIN_BEHAVIOR_SET, createBehaviorSet } from "../behaviors/registry.js";
import { findBehaviorResolutionErrors } from "../behaviors/validation.js";
import type { CardBehaviorSet } from "../behaviors/types.js";
import { assertBehaviorFrameStates } from "../effects/handlers/behavior.js";
import { attemptedTrainer, definition } from "../state/queries.js";
import { resolve } from "../lifecycle/resolution.js";
import { intent } from "../state/evidence.js";
import {
  type MatchConfig,
  type EngineContext,
  canonical,
  type MatchHotState,
  type AdvanceInput,
  type Action,
  type Position,
  clone,
  type Decision,
} from "../state/model.js";
import {
  type MatchContentBundle,
  seats,
  validateDeck,
  unresolvedGroup,
  type SeatId,
} from "../domain/content.js";
import {
  createEngineTx,
  initial,
  seal,
  commandKey,
  type TransitionCache,
} from "../effects/mutate.js";
import { allowed, isLegal } from "../legality/queries.js";
import { setup, resumeOpening } from "../lifecycle/setup.js";
import { checkpoint, endTurn, settle } from "../lifecycle/turn.js";
import { attack } from "../lifecycle/attack.js";
import { checkHotInvariants } from "../invariants/checks.js";

function freeze(value: unknown) {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const child of Object.values(value)) freeze(child);
    Object.freeze(value);
  }
}

export function reachableContent(source: MatchContentBundle, ids: readonly number[]) {
  const prints = Object.fromEntries([...new Set(ids)].map((id) => [id, source.prints[id]!]));
  const keys = [...new Set(Object.values(prints).map((p) => p.gameplayId))].sort();
  const definitions = Object.fromEntries(keys.map((id) => [id, source.definitions[id]!]));
  return { version: source.version, prints, definitions };
}

/** Production opening. The full-roster fixture adapter below shares the same rules. */
export function openMatch(config: MatchConfig, behaviors = BUILTIN_BEHAVIOR_SET) {
  return start(config, behaviors, true);
}

export function start(
  config: MatchConfig,
  behaviors: CardBehaviorSet = BUILTIN_BEHAVIOR_SET,
  production = false,
) {
  const ids = [...config.decks.A, ...config.decks.B];
  const { content, rules: format, decks } = config;
  const errors = findBehaviorResolutionErrors(content, ids, behaviors);
  if (!seats.every((a) => validateDeck(decks[a], content, format))) throw Error("invalid deck");
  const flagged = unresolvedGroup(content, ids);
  const missing = errors.join("; ") || (flagged ? "unresolved combination" : null);
  if (missing && !format.strictCombinationAdmission) throw Error(missing);
  if (production) {
    config = { ...config, content: reachableContent(config.content, ids) };
    behaviors = createBehaviorSet([...behaviors.values()], { includeBuiltins: false });
  }
  const { config: opening, instances, manifest, ...state } = initial(config);
  const context: EngineContext = { config: opening, instances, manifest, behaviors };
  if (production) freeze(context);
  const s = { ...state, ...context };
  const conflict = format.strictCombinationAdmission && findConflict(s, true);
  if (missing || conflict) {
    const sources = missing ? (flagged ?? []) : conflict || [];
    const detail = rulingDiagnostic(state, "admission", sources, missing ?? undefined);
    return { context, ...unresolved(state, detail) };
  }
  const tx = createEngineTx(s);
  flowOps.start(tx);
  return { context, ...checked(context, seal(tx, 0)) };
}
function checked(ctx: EngineContext, delta: ReturnType<typeof seal>) {
  const violations = checkHotInvariants(ctx, delta.state, delta);
  if (violations.length) throw Error(canonical(violations));
  return delta;
}
function unresolved(state: MatchHotState, diagnostic: ReturnType<typeof rulingDiagnostic>) {
  return { status: "unresolved_ruling" as const, state, events: [], receipt: null, diagnostic };
}

export function advance(
  ctx: EngineContext,
  hot: MatchHotState,
  input: AdvanceInput,
  cache: TransitionCache,
) {
  if (hot.matchId !== ctx.config.matchId) throw Error("opening mismatch");
  try {
    return propose(ctx, hot, input, cache);
  } catch (error) {
    if (!(error instanceof Unresolved)) throw error;
    return unresolved(hot, rulingDiagnostic(hot, error.step, error.sources, error.message));
  }
}
function runBehaviorAction(tx: EngineTx, seat: SeatId, a: Action) {
  if (!executeBehaviorMainAction(tx, seat, a, boardAbilities(tx.s, seat), () => afterEffect(tx)))
    throw Error("unhandled behavior action: " + a.kind);
}
function versionError(state: Position, input: AdvanceInput) {
  const { actorSeat: seat, payload, expectedCommitVersion: v, expectedPromptGeneration: g } = input;
  const group = state.next.type === "decision" ? state.next.group : null;
  if (payload.type === "decision") {
    const own = group?.prompts.find((p) => p.seat === seat);
    if (!group || !own || group.sealed[own.seat]) return "rejected" as const;
    if (g !== own.generation || (v !== undefined && v !== group.opened)) return "stale" as const;
  } else if (group) return "rejected" as const;
  else if (v !== state.commitVersion || g !== undefined) return "stale" as const;
}

function rejectPairedTrainer(state: Position, seat: SeatId, a: Action) {
  if (
    a.kind === "trainer" &&
    a.cards?.length === 2 &&
    (state.config.rules.trainerCheck || trainerLocked(state)) &&
    state.current === seat &&
    state.next.type === "action"
  ) {
    const { trainer: _trainer, ...locks } = state.progress.locks;
    const unlocked = {
      ...state,
      config: { ...state.config, rules: { ...state.config.rules, trainerCheck: false } },
      progress: { ...state.progress, locks },
    };
    if (isLegal(unlocked, seat, a)) throw new Unresolved("paired trainer check");
  }
}

function trainerLockApplies(state: Position, seat: SeatId, a: Action) {
  const lock = state.progress.locks.trainer;
  return (
    lock?.seat === seat &&
    lock.turn === state.players[seat].personalTurns &&
    (["trainer", "tool", "stadium"].includes(a.kind) ||
      (a.kind === "evolve" && a.candy) ||
      (a.kind === "play" && definition(state, attemptedTrainer(state, a)!).category === "trainer"))
  );
}

function dispatchAction(tx: EngineTx, seat: SeatId, a: Action) {
  switch (a.kind) {
    case "embrace":
      return runBehaviorAction(tx, seat, a);
    case "pass":
      return endTurn(tx);
    case "attack":
      return attack(tx, a.attack);
    case "trainer":
      if (flowOps.trainer(tx, a.cards)) resolve(tx);
      return;
    case "recover_discard":
      flowOps.pushFrame(
        tx,
        [{ kind: "discard_recovery" }],
        [tx.s.players[seat].discard[a.index]!],
        "M",
      );
      return resolve(tx);
    case "retreat":
      boardOps.retreat(tx, a.bench, a.discard);
      if (tx.s.next.type !== "action") return;
      break;
    case "attach_batch":
      flowOps.batch(tx, a.cards, a.target);
      break;
    case "play":
      boardOps.place(tx, seat, [a.card]);
      break;
    case "attach":
      attachmentOps.attach(tx, a.card, a.target);
      break;
    default:
      flowOps.dynamic(tx, a);
  }
  afterEffect(tx);
}
function applyAction(tx: EngineTx, seat: SeatId, a: Action) {
  const state = tx.s;
  rejectPairedTrainer(state, seat, a);
  if (!isLegal(state, seat, a)) return false;
  if (trainerLockApplies(state, seat, a)) {
    if (state.config.rules.granular)
      flowOps.pause(tx, { kind: "check", action: clone(a), card: attemptedTrainer(state, a)! });
    else {
      flowOps.trainerAttempt(tx, a);
      afterEffect(tx);
    }
  } else dispatchAction(tx, seat, a);
  return true;
}

function applyDecision(tx: EngineTx, seat: SeatId, d: Decision) {
  const state = tx.s;
  const group = state.next.type === "decision" ? state.next.group : null;
  const p = group?.prompts.find((x) => x.seat === seat);
  if (!p || group!.sealed[seat] || !allowed(p, d)) return false;
  const answers = flowOps.answer(tx, seat, d);
  if (!answers) return true;
  if (state.progress.task) resume(tx, answers);
  else if (d.kind === "overflow") {
    boardOps.shrink(tx, d.indices);
    if (tx.s.progress.interrupted) {
      if (!boardOps.capacity(tx)) {
        flowOps.restoreTask(tx);
        resume(tx);
      }
    } else checkpoint(tx);
  } else if (state.stack.length) resolve(tx, d);
  else if (d.kind === "prize") {
    for (const slot of "slots" in d ? d.slots : [d.slot]) prizeOps.prize(tx, seat, slot);
    if (!prizeOps.prizeWindow(tx)) settle(tx);
  } else if (d.kind === "promote") {
    boardOps.promote(tx, seat, d.bench);
    settle(tx);
  } else setup(tx, seat, d, answers);
  return true;
}

function applyInput(tx: EngineTx, seat: SeatId | "system", payload: AdvanceInput["payload"]) {
  const state = tx.s;
  if (seat === "system") {
    if (
      payload.type !== "auto_continue" ||
      state.next.type !== "auto_continue" ||
      (!state.progress.task && state.window !== "S2")
    )
      return false;
    if (state.progress.task) resume(tx);
    else resumeOpening(tx);
    return true;
  }
  if (payload.type === "action") return applyAction(tx, seat, payload.action);
  if (payload.type === "decision") return applyDecision(tx, seat, payload.decision);
  return false;
}

function propose(
  ctx: EngineContext,
  hot: MatchHotState,
  input: AdvanceInput,
  cache: TransitionCache,
) {
  const { actorSeat: seat, commandId, payload } = input;
  const state = { ...hot, ...ctx };
  assertBehaviorFrameStates(state);
  const unchanged = { state: hot, events: [], receipt: null };
  const reject = (status: "rejected" | "command_id_conflict" | "stale") => ({
    ...unchanged,
    status,
  });
  if (!commandId || seat === "spectator" || (seat !== "system" && !seats.includes(seat)))
    return reject("rejected");
  const receipt = cache.receipts.get(commandKey(seat, commandId));
  if (receipt)
    return receipt.intent === intent(input)
      ? { ...unchanged, status: "idempotent_replay" as const, receipt: clone(receipt) }
      : reject("command_id_conflict");
  const error = versionError(state, input);
  if (error) return reject(error);
  const tx = createEngineTx({ ...clone(hot), ...ctx });
  if (!applyInput(tx, seat, payload)) return reject("rejected");
  const conflict = tx.s.turn && findConflict(tx.s);
  if (conflict) return unresolved(hot, rulingDiagnostic(hot, "abilities", conflict));
  return checked(ctx, seal(tx, hot.turn, input, cache.views));
}
