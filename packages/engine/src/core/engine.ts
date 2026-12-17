import { resolve } from "../effects/interpreter.js";
import { intent } from "../state/evidence.js";
import {
  clone,
  canonical,
  type AdvanceInput,
  type MatchConfig,
  type MatchState,
} from "../state/model.js";
import { seats, validateDeck } from "../domain/content.js";
import { Mutation, initial } from "../effects/mutate.js";
import { allowed, isLegal } from "../legality/queries.js";
import { setup, resumeOpening } from "../lifecycle/setup.js";
import { endTurn } from "../lifecycle/turn.js";
import { attack } from "../lifecycle/attack.js";
import { settle } from "../checkpoints/knockout.js";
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
  const m = new Mutation(initial(config));
  m.start();
  return candidate(m.s, 0);
}
export function advanceMatch(state: MatchState, input: AdvanceInput) {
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
      state.window !== "S2"
    )
      return reject("rejected");
    resumeOpening(m);
  } else if (payload.type === "action") {
    const a = payload.action;
    if (!isLegal(state, seat, a)) return reject("rejected");
    switch (a.kind) {
      case "trainer":
        if (m.trainer(a.cards)) resolve(m);
        break;
      case "pass":
        endTurn(m);
        break;
      case "play":
        m.place(seat, [a.card]);
        break;
      case "attach":
        m.attach(a.card, a.target);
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
      if (state.stack.length) resolve(m, d);
      else if (d.kind === "prize") {
        for (const slot of "slots" in d ? d.slots : [d.slot]) m.prize(seat, slot);
        settle(m);
      } else if (d.kind === "promote") {
        m.promote(seat, d.bench);
        settle(m);
      } else setup(m, seat, d, answers);
    }
  } else return reject("rejected");
  m.seal(input, state);
  return candidate(m.s, state.events.length);
}
