import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, it } from "vitest";
import {
  advanceMatch,
  appendJournal,
  auditSnapshot,
  canonical,
  checkAuditInvariants,
  checkHotInvariants,
  clone,
  commandKey,
  journal,
  observerKeys,
  openMatch,
  projectStep,
  readMatch,
  roleFor,
  type IdempotencyReceipt,
  type MatchState,
  type TransitionDelta,
} from "@open-poke-dojo/engine";
import { example, walkthrough } from "../src/index.js";

const candidate = () => {
  const original = example(),
    opening = openMatch(original, DEFAULT_RULE_SCRIPTS);
  if (opening.status !== "candidate") throw Error(opening.status);
  return { opening, original };
};

it("freezes only reachable definitions and leaves the caller's roster untouched", () => {
  const { opening, original } = candidate(),
    { context, state } = opening;
  const ids = [...new Set([...original.decks.A, ...original.decks.B])];
  expect(Object.keys(context.instances)).toHaveLength(120);
  expect(Object.keys(context.config.content.prints)).toHaveLength(ids.length);
  expect(Object.keys(context.config.content.definitions)).toHaveLength(ids.length);
  expect(Object.isFrozen(context)).toBe(true);
  expect(Object.isFrozen(context.config.decks.A)).toBe(true);
  expect(Object.isFrozen(context.config.content.prints[ids[0]!])).toBe(true);
  expect(Object.isFrozen(context.behaviors)).toBe(true);
  expect(Object.isFrozen(original.decks.A)).toBe(false);
  original.decks.A.reverse();
  expect(context.config.decks.A).not.toEqual(original.decks.A);
  expect(() =>
    advanceMatch(context, { ...state, matchId: "another" }, walkthrough()[1]!.inputs[0]!, {
      views: opening.views,
      receipts: new Map(),
    }),
  ).toThrow(/opening mismatch/);
});

it("reproduces the full projections with deltas and never needs a history lookup for an accepted or retried command", () => {
  const { opening } = candidate(),
    { context } = opening;
  const log = journal(),
    receipts = new Map<string, IdempotencyReceipt>();
  const inputs = walkthrough().at(-1)!.inputs;
  let d: TransitionDelta = opening;
  const views = structuredClone(d.views);
  appendJournal(log, d);
  for (const [i, input] of inputs.entries()) {
    const before = canonical(d.state);
    const next = advanceMatch(context, d.state, input, { views, receipts });
    if (next.status !== "candidate") throw Error(next.status);
    expect(canonical(d.state)).toBe(before);
    expect(checkHotInvariants(context, next.state, next)).toEqual([]);
    d = next;
    receipts.set(commandKey(input.actorSeat, input.commandId), d.receipt!);
    appendJournal(log, d);
    const snapshot = auditSnapshot(context, d.state, log, inputs.slice(0, i + 1), [
      ...receipts.values(),
    ]);
    expect(checkAuditInvariants(snapshot, context.behaviors)).toEqual([]);
    for (const key of observerKeys) {
      const prev = views[key],
        v = d.views[key];
      views[key] = {
        ...v,
        events: prev.events.concat(v.events),
        eventTurns: prev.eventTurns.concat(v.eventTurns),
        signs: prev.signs.concat(v.signs),
        mulligans: prev.mulligans.concat(v.mulligans),
      };
      expect(views[key]).toEqual(readMatch(snapshot, roleFor(key), context.behaviors));
    }
    const again = advanceMatch(context, d.state, input, { views, receipts });
    expect(again.status).toBe("idempotent_replay");
    expect(again.state).toBe(d.state);
    expect(again.events).toEqual([]);
    const changed = { ...input, expectedCommitVersion: d.state.commitVersion + 1 };
    expect(advanceMatch(context, d.state, changed, { views, receipts }).status).toBe(
      "command_id_conflict",
    );
    for (const field of [
      "events",
      "receipts",
      "inputs",
      "config",
      "instances",
      "random.records",
      "progress.coins",
      "progress.rps",
    ])
      expect(d.state).not.toHaveProperty(field);
  }
});

it("independently checks movement, active-form sequence, previous turn and pending knockouts against the ledger", () => {
  const final = walkthrough().at(-1)!;
  const corrupt = (change: (s: MatchState) => void, code: string, detail: string) => {
    const s = clone(final);
    change(s);
    expect(checkAuditInvariants(s, DEFAULT_RULE_SCRIPTS)).toContainEqual({ code, detail });
  };
  corrupt(
    (s) => {
      s.players.B.active!.movedToActiveTurn = s.turn;
    },
    "I32",
    "active movement",
  );
  corrupt(
    (s) => {
      s.transitionSeq++;
    },
    "I32",
    "activation provenance",
  );
  corrupt(
    (s) => {
      s.previousTurn!.seat = s.current;
    },
    "I05",
    "previous turn",
  );
  corrupt(
    (s) => {
      s.turnKnockouts = [];
    },
    "I05",
    "turn knockouts",
  );
  corrupt(
    (s) => {
      s.stats.evolutions++;
    },
    "I10",
    "match statistics",
  );
});

it("computes candidate view versions without mutating committed state or the previous projection", () => {
  const { opening } = candidate();
  const previous = clone(opening.views);
  const before = canonical(opening.state);
  const log = journal();
  log.events.push({ type: "cardsInspected", seat: "A", cards: [opening.state.players.B.deck[0]!] });
  const projected = projectStep(
    { ...opening.context, ...opening.state },
    log,
    opening.state.turn,
    previous,
  );
  expect(projected.A.observerVersion).toBe(previous.A.observerVersion + 1);
  expect(projected.B.observerVersion).toBe(previous.B.observerVersion);
  expect(projected.spectator.events).toEqual([]);
  expect(projected.public_replay.events).toEqual([]);
  expect(previous).toEqual(opening.views);
  expect(canonical(opening.state)).toBe(before);
});

it("keeps nested offline snapshots independent when a caller edits a later test fixture", () => {
  const steps = walkthrough().at(-1)!;
  const before = clone(walkthrough()[1]!);
  const saved = canonical(before);
  const next = advanceMatch(before, steps.inputs[before.commitVersion]!, DEFAULT_RULE_SCRIPTS);
  if (next.status !== "candidate") throw Error(next.status);
  next.state.config.decks.A.reverse();
  next.state.receipts[0]!.intent = "changed";
  next.state.random.records[0]!.purpose = "changed";
  expect(canonical(before)).toBe(saved);
});
