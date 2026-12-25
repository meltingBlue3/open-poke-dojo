import {
  advanceMatch,
  canonical,
  createMatch,
  other,
  type MatchState,
  type AdvanceInput,
  type MatchResult,
} from "@open-poke-dojo/engine";
import type { MatchRow, TerminalInput, matchRepository } from "@open-poke-dojo/database";
import { DEFAULT_RULES_BEHAVIORS } from "@open-poke-dojo/rules";
import { digest } from "../content.js";
import { acting } from "./timers.js";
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
// Detect accidental changes to either the private opening or its immutable match metadata.
export function openingChecksum(
  row: Pick<
    MatchRow,
    | "id"
    | "mode"
    | "creationKey"
    | "format"
    | "roomCode"
    | "allowSpectators"
    | "seatAUserId"
    | "seatBUserId"
    | "seatATrainerId"
    | "seatBTrainerId"
    | "seatAName"
    | "seatBName"
    | "seatADeckName"
    | "seatBDeckName"
    | "aiDifficulty"
    | "contentVersion"
    | "contentDigest"
  >,
  opening: Omit<MatchRow["openingSnapshot"], "checksum">,
) {
  const {
    id,
    mode,
    creationKey,
    format,
    roomCode,
    allowSpectators,
    seatAUserId,
    seatBUserId,
    seatATrainerId,
    seatBTrainerId,
    seatAName,
    seatBName,
    seatADeckName,
    seatBDeckName,
    aiDifficulty,
    contentVersion,
    contentDigest,
  } = row;
  return digest({
    id,
    mode,
    creationKey,
    format,
    roomCode,
    allowSpectators,
    seatAUserId,
    seatBUserId,
    seatATrainerId,
    seatBTrainerId,
    seatAName,
    seatBName,
    seatADeckName,
    seatBDeckName,
    aiDifficulty,
    contentVersion,
    contentDigest,
    opening,
  });
}
function verifyOpening(row: MatchRow) {
  const snap = row.stateSnapshot;
  const { checksum, ...frozen } = row.openingSnapshot;
  const { config, timerSeconds } = frozen;
  check(
    checksum === openingChecksum(row, frozen) &&
      config.content.version === row.contentVersion &&
      config.rules.format === row.format &&
      config.matchId === row.id,
  );
  const sealed = row.timers.sealedDisplay,
    next = snap.next;
  check(!!sealed === (next.type === "decision" && next.group.prompts.length > 1));
  check(!sealed || (sealed.A >= row.timers.A && sealed.B >= row.timers.B));
  check(
    [row.timers.A, row.timers.B, ...(sealed ? [sealed.A, sealed.B] : [])].every(
      (n) => Number.isSafeInteger(n) && n >= 0 && n <= timerSeconds,
    ),
  );
  return frozen;
}
function reviewOutcome(
  row: MatchRow,
  state: MatchState,
  terminal: TerminalInput | null,
  saved: Evidence["result"],
) {
  const snap = row.stateSnapshot;
  if (terminal) {
    check(!state.result);
    const { type, loser } = terminal.payload;
    check(
      type === "timeout" ? terminal.actorSeat === "system" : loser && terminal.actorSeat === loser,
    );
    check(row.concededBy === (type === "concede" ? loser : null));
    {
      const expired = acting(state).filter((seat) => row.timers[seat] === 0);
      if (type === "timeout")
        check(expired.length > 0 && (expired.length === 1 ? expired[0] : null) === loser);
      else check(!expired.length && (loser === "A" || loser === "B"));
    }
    const winner = loser ? other(loser) : "draw";
    check(
      saved?.reason === type &&
        saved.winner === winner &&
        canonical(terminalSnapshot(state, winner)) === canonical(snap),
    );
  } else {
    check(row.concededBy === null);
    check(canonical(state) === canonical(snap));
    check((state.result?.reason ?? null) === (saved?.reason ?? null));
  }
}
function verifyCommands(
  row: MatchRow,
  state: MatchState,
  commands: Evidence["commands"],
  terminal: TerminalInput | null,
) {
  for (const [i, c] of commands.entries()) {
    const input = state.inputs[i] ?? terminal;
    const receipt =
      terminal && i === commands.length - 1
        ? { kind: "host-terminal.v1", timers: row.timers }
        : (state.receipts[i] ?? null);
    check(
      input &&
        canonical(c.inputPayload) === canonical(input) &&
        c.seat === input.actorSeat &&
        c.commandId === input.commandId &&
        c.normalizedIntent === intent(input) &&
        c.fromVersion === i &&
        c.toVersion === i + 1 &&
        canonical(c.receipt) === canonical(receipt),
    );
  }
}
function verifyEventLog(
  state: MatchState,
  ruleEvents: Evidence["ruleEvents"],
  openingLength: number,
) {
  check(ruleEvents.length === state.events.length);
  let start = 0;
  for (let version = 0; version <= state.commitVersion; version++) {
    const end = version === 0 ? openingLength : state.receipts[version - 1]!.eventEnd;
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
}
export function verify(
  row: MatchRow,
  { commands, ruleEvents, presentationEvents, result: saved }: Evidence,
) {
  const snap = row.stateSnapshot;
  const frozen = verifyOpening(row);
  const { config } = frozen;
  const last = commands.at(-1)?.inputPayload;
  const terminal =
    last?.payload.type === "timeout" || last?.payload.type === "concede"
      ? (last as TerminalInput)
      : null;
  // Replay the durable log once, independently of state_snapshot and the active provider.
  const opening = createMatch(config, DEFAULT_RULES_BEHAVIORS);
  check(opening.status === "candidate");
  let state = opening.state;
  const projected = publicEvents(state, 0);
  for (const command of terminal ? commands.slice(0, -1) : commands) {
    const next = advanceMatch(state, command.inputPayload as AdvanceInput, DEFAULT_RULES_BEHAVIORS);
    check(next.status === "candidate");
    projected.push(...publicEvents(next.state, state.turn, projected.length));
    state = next.state;
  }
  check(
    canonical(projected) === canonical(presentationEvents.map(({ id: _id, ...event }) => event)),
  );
  reviewOutcome(row, state, terminal, saved);
  check(
    row.commitVersion === snap.commitVersion &&
      row.id === state.config.matchId &&
      canonical(row.versionManifest) === canonical(state.manifest),
  );
  check((row.status === "ended") === !!saved && commands.length === row.commitVersion);
  verifyCommands(row, state, commands, terminal);
  verifyEventLog(state, ruleEvents, opening.events.length);
  if (saved) {
    const projected = result(state, presentationEvents, saved.winner, saved.reason, frozen.faces);
    check(
      saved.winner === snap.result?.winner &&
        canonical(saved.summary) === canonical(projected.summary) &&
        canonical(saved.faces) === canonical(projected.faces),
    );
  }
  return terminal ? snap : state;
}
