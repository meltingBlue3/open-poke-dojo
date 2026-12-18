import {
  canonical,
  createMatch,
  restoreMatch,
  replayMatch,
  other,
  type MatchState,
  type AdvanceInput,
  type MatchResult,
} from "@open-poke-dojo/engine";
import type { MatchRow, TerminalInput, matchRepository } from "@open-poke-dojo/database";
import { publicEvents, result } from "./summary.js";
type Evidence = Awaited<ReturnType<ReturnType<typeof matchRepository>["getMatchReplay"]>>;
export function intent(input: AdvanceInput | TerminalInput) {
  return canonical(
    "expectedPromptGeneration" in input
      ? { ...input.payload, expectedPromptGeneration: input.expectedPromptGeneration }
      : input.payload,
  );
}
// Host termination is a separate commit after the last replayable engine boundary.
export function terminalSnapshot(state: MatchState, winner: MatchResult["winner"]): MatchState {
  const v = state.observerVersions;
  return {
    ...state,
    commitVersion: state.commitVersion + 1,
    window: "ended",
    next: { type: "ended" },
    progress: { ...state.progress, task: null },
    result: { winner, reason: "ordinary" },
    observerVersions: {
      A: v.A + 1,
      B: v.B + 1,
      spectator: v.spectator + 1,
      public_replay: v.public_replay + 1,
    },
  };
}
function check(ok: unknown): asserts ok {
  if (!ok) throw Error("Invalid durable evidence");
}
export function verify(
  row: MatchRow,
  { commands, ruleEvents, presentationEvents, result: saved }: Evidence,
) {
  const snap = row.stateSnapshot;
  const last = commands.at(-1)?.inputPayload;
  const terminal =
    last?.payload.type === "timeout" || last?.payload.type === "concede"
      ? (last as TerminalInput)
      : null;
  let state: MatchState;
  if (terminal) {
    const replay = replayMatch(snap.config, snap.inputs);
    check(replay.status === "insufficient_evidence" && !replay.state.result);
    state = replay.state;
    const { type, loser } = terminal.payload;
    check(
      type === "timeout" ? terminal.actorSeat === "system" : loser && terminal.actorSeat === loser,
    );
    check(row.concededBy === (type === "concede" ? loser : null));
    const winner = loser ? other(loser) : "draw";
    check(
      saved?.reason === type &&
        saved.winner === winner &&
        canonical(terminalSnapshot(state, winner)) === canonical(snap),
    );
  } else {
    const restored = restoreMatch(snap, snap.config);
    check(restored.status === "restored");
    state = restored.state;
    check((state.result?.reason ?? null) === (saved?.reason ?? null));
  }
  check(
    row.commitVersion === snap.commitVersion &&
      row.id === state.config.matchId &&
      canonical(row.versionManifest) === canonical(state.manifest),
  );
  check((row.status === "ended") === !!saved && commands.length === row.commitVersion);
  for (const [i, c] of commands.entries()) {
    const input = state.inputs[i] ?? terminal;
    check(
      input &&
        canonical(c.inputPayload) === canonical(input) &&
        c.seat === input.actorSeat &&
        c.commandId === input.commandId &&
        c.normalizedIntent === intent(input) &&
        c.fromVersion === i &&
        c.toVersion === i + 1 &&
        canonical(c.receipt) === canonical(state.receipts[i] ?? null),
    );
  }
  check(ruleEvents.length === state.events.length);
  const opening = createMatch(state.config);
  check(opening.status === "candidate");
  let start = 0;
  for (let version = 0; version <= state.commitVersion; version++) {
    const end = version === 0 ? opening.events.length : state.receipts[version - 1]!.eventEnd;
    for (let i = start; i < end; i++) {
      const e = ruleEvents[i];
      check(
        e &&
          e.commitVersion === version &&
          e.eventIndex === i - start &&
          canonical(e.event) === canonical(state.events[i]),
      );
    }
    start = end;
  }
  check(start === ruleEvents.length);
  check(
    canonical(presentationEvents.map((e) => e.event)) ===
      canonical(publicEvents(state, 0).map((e) => e.event)),
  );
  if (saved)
    check(
      saved.winner === snap.result?.winner &&
        canonical(saved.summary) ===
          canonical(result(state, presentationEvents, saved.winner, saved.reason).summary),
    );
  return terminal ? snap : state;
}
