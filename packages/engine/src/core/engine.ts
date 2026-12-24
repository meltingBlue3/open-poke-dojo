import { resume, afterEffect } from "../lifecycle/resume.js";
import {
  boardAbilities,
  conflict,
  diagnostic,
  Unresolved,
  trainerLocked,
} from "../modifiers/rules.js";
import { executeBehaviorMainAction } from "../behaviors/registry.js";
import { assertBehaviorFrameStates } from "../effects/handlers/behavior.js";
import { definition } from "../state/queries.js";
import { resolve } from "../effects/interpreter.js";
import { intent } from "../state/evidence.js";
import {
  clone,
  canonical,
  type Action,
  type AdvanceInput,
  type MatchConfig,
  type MatchState,
} from "../state/model.js";
import { seats, validateDeck, unresolvedGroup, type SeatId } from "../domain/content.js";
import { Mutation, initial } from "../effects/mutate.js";
import { allowed, isLegal } from "../legality/queries.js";
import { setup, resumeOpening } from "../lifecycle/setup.js";
import { endTurn } from "../lifecycle/turn.js";
import { attack } from "../lifecycle/attack.js";
import { checkpoint, settle } from "../checkpoints/knockout.js";
import { checkInvariants } from "../invariants/checks.js";
export { project as readMatch } from "../visibility/projector.js";
function candidate(state: MatchState, start: number) {
  const errors = checkInvariants(state);
  if (errors.length) throw Error(canonical(errors));
  return {
    status: "candidate" as const,
    state,
    events: clone(state.events.slice(start)),
    receipt: clone(state.receipts.at(-1) ?? null),
  };
}
export function createMatch(config: MatchConfig) {
  if (!seats.every((a) => validateDeck(config.decks[a], config.content, config.rules)))
    throw Error("invalid deck");
  const flagged = unresolvedGroup(config.content, [...config.decks.A, ...config.decks.B]);
  const initialState = initial(config);
  if (config.rules.strictCombinationAdmission && (flagged || conflict(initialState, true)))
    return {
      status: "unresolved_ruling" as const,
      state: initialState,
      events: [],
      receipt: null,
      diagnostic: flagged
        ? {
            ...diagnostic(initialState, true),
            sources: [...flagged],
            conflictingOrders: [[...flagged], [...flagged].reverse()],
            missingEvidence: "unresolved definition group",
          }
        : diagnostic(initialState, true),
    };
  if (flagged) throw Error("unresolved combination");
  const m = new Mutation(initialState);
  m.start();
  return candidate(m.s, 0);
}
export function advanceMatch(state: MatchState, input: AdvanceInput) {
  try {
    assertBehaviorFrameStates(state);
    return propose(state, input);
  } catch (error) {
    if (!(error instanceof Unresolved)) throw error;
    const sources = error.sources;
    return {
      status: "unresolved_ruling" as const,
      state: clone(state),
      events: [],
      receipt: null,
      diagnostic: {
        sources,
        step: error.step,
        conflictingOrders: sources.length ? [sources, [...sources].reverse()] : [],
        missingEvidence: error.message,
        lastTrustedCommitVersion: state.commitVersion,
      },
    };
  }
}
function runBehaviorAction(m: Mutation, seat: SeatId, a: Action) {
  if (!executeBehaviorMainAction(m, seat, a, boardAbilities(m.s, seat), () => afterEffect(m)))
    throw Error("unhandled behavior action: " + a.kind);
}
function propose(state: MatchState, input: AdvanceInput) {
  const {
    actorSeat: seat,
    commandId,
    payload,
    expectedCommitVersion: v,
    expectedPromptGeneration: g,
  } = input;
  const reject = (status: "rejected" | "command_id_conflict" | "stale") => ({
    status,
    state: clone(state),
    events: [],
    receipt: null,
  });
  if (!commandId || seat === "spectator" || (seat !== "system" && !seats.includes(seat)))
    return reject("rejected");
  const receipt = state.receipts.find((r) => r.seat === seat && r.commandId === commandId);
  if (receipt)
    return receipt.intent === intent(input)
      ? {
          status: "idempotent_replay" as const,
          state: clone(state),
          events: [],
          receipt: clone(receipt),
        }
      : reject("command_id_conflict");
  const group = state.next.type === "decision" ? state.next.group : null;
  if (payload.type === "decision") {
    const own = group?.prompts.find((p) => p.seat === seat);
    if (!group || !own || group.sealed[own.seat]) return reject("rejected");
    if (g !== own.generation || (v !== undefined && v !== group.opened)) return reject("stale");
  } else if (group) return reject("rejected");
  else if (v !== state.commitVersion || g !== undefined) return reject("stale");
  const m = new Mutation(clone(state));
  if (seat === "system") {
    if (
      payload.type !== "auto_continue" ||
      state.next.type !== "auto_continue" ||
      (!state.progress.task && state.window !== "S2")
    )
      return reject("rejected");
    if (state.progress.task) resume(m);
    else resumeOpening(m);
  } else if (payload.type === "action") {
    const a = payload.action;
    if (
      a.kind === "trainer" &&
      a.cards?.length === 2 &&
      (state.config.rules.trainerCheck || trainerLocked(state)) &&
      state.current === seat &&
      state.next.type === "action"
    ) {
      const unlocked = clone(state);
      unlocked.config.rules.trainerCheck = false;
      delete unlocked.progress.locks.trainer;
      if (isLegal(unlocked, seat, a)) throw new Unresolved("paired trainer check");
    }
    if (!isLegal(state, seat, a)) return reject("rejected");
    const lock = state.progress.locks.trainer;
    if (
      lock?.seat === seat &&
      lock.turn === state.players[seat].personalTurns &&
      (["trainer", "tool", "stadium"].includes(a.kind) ||
        (a.kind === "evolve" && a.candy) ||
        (a.kind === "play" && definition(state, m.attemptCard(a)).category === "trainer"))
    ) {
      if (state.config.rules.granular)
        m.pause({ kind: "check", action: clone(a), card: m.attemptCard(a) });
      else {
        m.trainerAttempt(a);
        afterEffect(m);
      }
    } else
      switch (a.kind) {
        case "attach_batch":
          m.batch(a.cards, a.target);
          afterEffect(m);
          break;
        case "embrace":
          runBehaviorAction(m, seat, a);
          break;
        case "assemble":
        case "evolve":
        case "tool":
        case "role":
        case "stadium":
        case "use_stadium":
        case "ability":
        case "discard_self":
          m.dynamic(a);
          if (m.s.stack.length) resolve(m);
          else {
            m.effectCheckpoint();
            checkpoint(m);
          }
          break;
        case "trainer":
          if (m.trainer(a.cards)) resolve(m);
          break;
        case "pass":
          endTurn(m);
          break;
        case "play":
          m.place(seat, [a.card]);
          afterEffect(m);
          break;
        case "attach":
          m.attach(a.card, a.target);
          afterEffect(m);
          break;
        case "retreat":
          m.retreat(a.bench, a.discard);
          break;
        case "attack":
          attack(m, a.attack);
          break;
      }
  } else if (payload.type === "decision") {
    const p = group?.prompts.find((x) => x.seat === seat),
      d = payload.decision;
    if (!p || group!.sealed[seat] || !allowed(p, d)) return reject("rejected");
    const answers = m.answer(seat, d);
    if (answers) {
      if (state.progress.task) resume(m, answers);
      else if (d.kind === "overflow") {
        m.shrink(d.indices);
        if (m.s.progress.interrupted) {
          if (!m.capacity()) {
            m.restoreTask();
            resume(m);
          }
        } else checkpoint(m);
      } else if (state.stack.length) resolve(m, d);
      else if (d.kind === "prize") {
        for (const slot of "slots" in d ? d.slots : [d.slot]) m.prize(seat, slot);
        if (!m.prizeWindow()) settle(m);
      } else if (d.kind === "promote") {
        m.promote(seat, d.bench);
        settle(m);
      } else setup(m, seat, d, answers);
    }
  } else return reject("rejected");
  if (
    m.s.next.type === "action" &&
    payload.type === "action" &&
    payload.action.kind === "retreat"
  ) {
    m.effectCheckpoint();
    checkpoint(m);
  }
  if (m.s.turn && conflict(m.s))
    return {
      status: "unresolved_ruling" as const,
      state: clone(state),
      events: [],
      receipt: null,
      diagnostic: diagnostic(state, false, m.s),
    };
  m.seal(input, state);
  return candidate(m.s, state.events.length);
}
