import { expect, test, vi } from "vitest";
import { temporaryPostgres } from "../packages/database/test/cluster.js";
import { matchRepository, type MatchRepository } from "../packages/database/src/index.js";
import {
  advanceMatch,
  hotState,
  openMatch,
  type MatchHotState,
  type MatchState,
} from "../packages/engine/src/index.js";
import { apply, atPoisonKnockout, scripts } from "../packages/test-utils/test/m720-fixture.js";
import {
  acceptDelta,
  commandEvidence,
  sessionFrom,
} from "../apps/server/src/rooms/engine-session.js";
import { publicEvents } from "../apps/server/src/rooms/summary.js";
import { digest } from "../apps/server/src/content.js";

// Inject synthetic behaviors only into this worker. Use the real opening, verifier and journal.
vi.doMock("../packages/rules/dist/index.js", async (original) => ({
  ...(await original<object>()),
  DEFAULT_RULE_SCRIPTS: scripts,
}));
const { verify, intent, openingChecksum } = await import("../apps/server/src/rooms/recovery.js");

const writerLease = "m720-writer";
function timers(state: MatchHotState) {
  const remaining = { A: 900, B: 900 };
  return state.next.type === "decision" && state.next.group.prompts.length > 1
    ? { ...remaining, sealedDisplay: remaining }
    : remaining;
}
async function start(repo: MatchRepository, { config }: MatchState) {
  const opening = openMatch(config, scripts);
  if (opening.status !== "candidate") throw Error("Invalid synthetic opening");
  const metadata = {
    id: config.matchId,
    contentVersion: config.content.version,
    contentDigest: digest(config.content),
    mode: "solo_mirror" as const,
    format: config.rules.format!,
    creationKey: config.matchId,
    roomCode: null,
    allowSpectators: true,
    aiDifficulty: null,
    seatAUserId: "owner",
    seatATrainerId: "A",
    seatAName: "A",
    seatADeckName: "A",
    seatBUserId: "owner",
    seatBTrainerId: "B",
    seatBName: "B",
    seatBDeckName: "B",
  };
  const frozen = {
    config: opening.context.config,
    faces: {},
    timerSeconds: 900,
    intentDigest: digest(config.decks),
  };
  await repo.createMatchRecord({
    match: {
      ...metadata,
      writerLease,
      status: "active",
      commitVersion: 0,
      versionManifest: opening.context.manifest,
      timers: timers(opening.state),
      openingSnapshot: { ...frozen, checksum: openingChecksum(metadata, frozen) },
      stateSnapshot: opening.state,
    },
    participants: [],
    ruleEvents: opening.events,
    presentationEvents: publicEvents(opening),
  });
  return { session: sessionFrom(opening), state: opening.state };
}

async function roundTrip(writer: MatchRepository, reader: MatchRepository, expected: MatchState) {
  let { session, state } = await start(writer, expected);
  const matchId = state.matchId;
  const decisions = [];
  for (const input of expected.inputs) {
    const delta = advanceMatch(session.context, state, input, session);
    if (delta.status !== "candidate" || input.actorSeat === "spectator") throw Error(delta.status);
    const commit = {
      matchId,
      writerLease,
      seat: input.actorSeat,
      commandId: input.commandId,
      inputPayload: input,
      normalizedIntent: intent(input),
      expectedCommitVersion: state.commitVersion,
      stateSnapshot: delta.state,
      ruleEvents: delta.events,
      timers: timers(delta.state),
      receipt: commandEvidence(delta),
      presentationEvents: publicEvents(delta),
    };
    expect((await writer.commitMatchTransition(commit)).outcome).toBe("committed");
    acceptDelta(session, delta);
    const evidence = await reader.getMatchReplay(matchId);
    const stored = evidence.match!;
    const cold = verify(stored, evidence);
    expect(cold.state).toEqual(delta.state);
    expect(cold.session.views).toEqual(session.views);
    expect(cold.session.receipts).toEqual(session.receipts);
    // Continue from the JSONB column with a newly reconstructed session, never the live candidate.
    state = stored.stateSnapshot;
    session = cold.session;
    if (state.turn > 0 && state.next.type === "decision") {
      const p = state.next.group.prompts[0]!;
      decisions.push([state.window, p.seat, p.kind, !!state.stack.at(-1)?.stepState]);
      expect((await writer.commitMatchTransition(commit)).outcome).toBe("idempotent_replay");
    }
  }
  expect(state).toEqual(hotState(expected));
  expect(state.players.B.active!.damageCounters).toBe(0);
  expect(state.previousTurn?.knockouts).toEqual([]);
  expect(state.current).toBe("B");
  expect(decisions).toEqual([
    ["K", "A", "choose_option", false],
    ["Z", "A", "choose_order", false],
    ["Z", "A", "choose_option", false],
    ["Z", "A", "choose_option", true],
    ["Z", "B", "choose_option", false],
    ["K", "A", "prize", false],
    ["H", "B", "promote", false],
  ]);
}

test("M7.20 recovers the entry, D5 payment, returned groups, both Z batches and C1 from PostgreSQL", async () => {
  let expected = apply(atPoisonKnockout(), "A", { kind: "prize", slots: [0] });
  expected = apply(expected, "B", { kind: "promote", bench: 0 });
  const cluster = await temporaryPostgres();
  try {
    const db = await cluster.connect("m720-write");
    await db.ensureSchema();
    const reader = await cluster.connect("m720-read");
    await roundTrip(matchRepository(db), matchRepository(reader), expected);
  } finally {
    await cluster.close();
  }
});
