import { visibleFaces } from "./faces.js";
import { openingChecksum, verify, terminalSnapshot } from "./recovery.js";
import { randomBytes, randomUUID, randomInt } from "node:crypto";
import { matchRepository, type MatchRow, type DojoDatabase } from "@open-poke-dojo/database";
import {
  createMatch,
  advanceMatch,
  readMatch,
  canonical,
  splitMixSeed,
  other,
  type SeatId,
  type AdvanceInput,
} from "@open-poke-dojo/engine";
import * as P from "@open-poke-dojo/protocol";
import {
  policyFacts,
  chooseObserverInput,
  policyStreams,
  type Difficulty,
} from "@open-poke-dojo/simulator";
import { materialize } from "@open-poke-dojo/rules";
import { expandDeck } from "@open-poke-dojo/cards";
import { digest, requireProfile, type ContentProvider } from "../content.js";
import type { Identity } from "../sessions/auth.js";
import { fail } from "../sessions/failure.js";
import { Clock, acting, type TimerConfig } from "./timers.js";
import { meta, publicEvents, result, seatFor, type PublicEvent } from "./summary.js";
type Player = { user: Identity; deck: P.DeckRecord };
type Token = { matchId: string; seat: SeatId; observerVersion: number; commitVersion: number };
type Room = {
  row: MatchRow;
  clock: Clock;
  events: PublicEvent[];
  tokens: Map<string, Token>;
  timer?: NodeJS.Timeout;
  aiPending: boolean;
  failures: number;
  published: Map<string, string>;

  summary: P.MatchResultSummary | null;
};
export interface Options {
  timerConfig?: TimerConfig;
  /** Server-owned randomness for repeatable integration tests. Never taken from a player request. */
  nextMatchSeed?: () => number;
  afterCommitHook?: () => unknown;
  beforeCommitHook?: () => unknown;
}
export interface Delivery {
  view: (row: MatchRow, seat: SeatId | null, v: P.BattleViewEnvelope) => void;
  end: (row: MatchRow, r: P.MatchResultSummary) => void;
  pause: (row: MatchRow) => void;
}
export function coordinator(
  database: DojoDatabase,
  options: Options,
  send: Delivery,
  provider: ContentProvider,
) {
  const { catalogNamespace } = provider.catalog;
  const creationKey = (mode: P.MatchMode, a: string, b: string | null, key: string) =>
    canonical([catalogNamespace, mode, a, b, key]);
  const repo = matchRepository(database, catalogNamespace === "verification"),
    rooms = new Map<string, Room>(),
    queues = new Map<string, Promise<unknown>>();
  const readTokens = new Map<string, Map<string, Token>>();
  let closed = false;
  function enqueue<T>(id: string, fn: () => Promise<T>) {
    const work = (queues.get(id) ?? Promise.resolve()).then(fn, fn);
    queues.set(id, work);
    const done = () => {
      if (queues.get(id) === work) queues.delete(id);
    };
    void work.then(done, done);
    return work;
  }
  function envelope(r: Room, seat: SeatId | null) {
    const { row } = r;
    const e = P.buildBattleViewEnvelope(
      row.stateSnapshot,
      seat ? { role: "player", seat } : { role: "spectator" },
      row.mode,
      (matchId, seat, observerVersion) => {
        for (const [token, t] of r.tokens) if (t.seat === seat) return token;
        const token = randomBytes(18).toString("base64url");
        r.tokens.set(token, { seat, observerVersion, matchId, commitVersion: row.commitVersion });
        return token;
      },
      row.format,
      r.row.timers.sealedDisplay ?? r.clock.seconds,
    );
    if (row.status === "active") return e;
    const { actionToken: _token, ...rest } = e;
    return P.BattleViewEnvelopeSchema.parse({
      ...rest,
      prompt: null,
      legalActions: [],
      view: { ...e.view, actions: [], prompt: null, viewing: null, provisionalCoins: null },
    });
  }
  // Preserve the common display across checkpoints, cold reads and lease changes.
  function timersFor(r: Room, state: MatchRow["stateSnapshot"]) {
    const now = r.clock.seconds,
      previous = r.row.stateSnapshot.next,
      next = state.next;
    if (next.type !== "decision" || next.group.prompts.length < 2) return now;
    const same = previous.type === "decision" && previous.group.opened === next.group.opened;
    return { ...now, sealedDisplay: same ? (r.row.timers.sealedDisplay ?? now) : now };
  }
  function broadcast(r: Room) {
    for (const seat of ["A", "B", null] as const) {
      if (seat === "B" && !r.row.seatBUserId) continue;
      const e = envelope(r, seat),
        key = seat ?? "spectator",
        signature = canonical(e);
      if (r.published.get(key) === signature) continue;
      r.published.set(key, signature);
      send.view(r.row, seat, e);
    }
    if (r.summary) {
      rooms.delete(r.row.id);
      send.end(r.row, r.summary);
    }
  }
  async function durable<T>(r: Room, write: () => Promise<T>) {
    try {
      return await write();
    } catch (err) {
      fenced(r);
      throw err;
    }
  }
  async function pause(r: Room, code: string) {
    const reason = JSON.stringify({
      code,
      window: r.row.stateSnapshot.window,
      turn: r.row.stateSnapshot.turn,
      version: r.row.commitVersion,
    });
    if (!(await durable(r, () => repo.pauseMatchOnUnresolved({ ...guard(r.row), reason }))))
      return fenced(r);
    stop(r);
    r.row.status = "paused_unresolved";
    r.row.pauseReason = reason;
    broadcast(r);
    send.pause(r.row);
    return "unresolved_ruling" as const;
  }
  function guard(row: MatchRow) {
    return {
      matchId: row.id,
      expectedCommitVersion: row.commitVersion,
      writerLease: row.writerLease,
    };
  }
  function stop(r: Room) {
    clearInterval(r.timer);
    r.tokens.clear();
  }
  function fenced(r: Room) {
    stop(r);
    rooms.delete(r.row.id);
    return "stale" as const;
  }
  async function finish(r: Room, loser: SeatId | null, reason: "timeout" | "concede") {
    const terminalResult = result(
      r.row.stateSnapshot,
      r.events,
      loser ? other(loser) : "draw",
      reason,
      r.row.openingSnapshot.faces,
    );
    const input = {
      commandId: randomUUID(),
      actorSeat: reason === "concede" ? loser! : ("system" as const),
      payload: { type: reason, loser },
    };
    const stateSnapshot = terminalSnapshot(r.row.stateSnapshot, terminalResult.winner);
    if (
      !(await durable(r, () =>
        repo.commitTerminalOverride({
          input,
          stateSnapshot,
          normalizedIntent: canonical(input.payload),
          ...guard(r.row),
          concededBy: reason === "concede" ? loser : null,
          timers: r.clock.seconds,
          terminalResult,
        }),
      ))
    ) {
      fenced(r);
      fail(409);
    }
    stop(r);
    r.row.stateSnapshot = stateSnapshot;
    r.row.commitVersion = stateSnapshot.commitVersion;
    r.row.timers = r.clock.seconds;
    r.row.status = "ended";
    r.row.endedAt = new Date();
    r.summary = terminalResult.summary;
    broadcast(r);
    return { result: r.summary, faces: terminalResult.faces };
  }
  async function expired(r: Room) {
    const out = r.clock.charge(r.row.stateSnapshot);
    if (!out.length) return false;
    await finish(r, out.length === 1 ? out[0]! : null, "timeout");
    return true;
  }
  async function step(
    r: Room,
    input: AdvanceInput,
    normalizedIntent: string,
  ): Promise<P.BattleAck["status"]> {
    const { row } = r;
    const next = advanceMatch(row.stateSnapshot, input);
    if (next.status === "unresolved_ruling") return pause(r, "unresolved_ruling");
    if (next.status !== "candidate") return next.status;
    const state = next.state;
    const presentationEvents = publicEvents(state, row.stateSnapshot.turn, r.events.length);
    const terminalResult = state.result
      ? result(
          state,
          [...r.events, ...presentationEvents],
          state.result.winner,
          state.result.reason,
          row.openingSnapshot.faces,
        )
      : null;
    const actor = input.actorSeat;
    if (actor === "spectator") return "rejected";
    const timers = timersFor(r, state);
    const { outcome } = await durable(r, async () => {
      const committed = await repo.commitMatchTransition({
        ...guard(row),
        seat: actor,
        commandId: input.commandId,
        normalizedIntent,
        inputPayload: input,
        receipt: next.receipt,
        stateSnapshot: state,
        timers,
        ruleEvents: next.events,
        presentationEvents,
        ...(terminalResult ? { terminalResult } : {}),
        ...(options.beforeCommitHook ? { beforeCommitHook: options.beforeCommitHook } : {}),
      });
      if (committed.outcome === "committed") await options.afterCommitHook?.();
      return committed;
    });
    if (outcome !== "committed") {
      fenced(r);
      if (outcome === "idempotent_replay" && actor !== "system") {
        const current = await read(row.id);
        send.view(current.row, actor, envelope(current, actor));
      }
      return outcome === "version_conflict" ? "stale" : outcome;
    }
    r.events.push(...presentationEvents);
    r.tokens.clear();
    r.clock.resume();
    row.stateSnapshot = state;
    row.commitVersion = state.commitVersion;
    row.timers = timers;
    r.failures = 0;

    if (terminalResult) {
      stop(r);
      row.status = "ended";
      row.endedAt = new Date();
      r.summary = terminalResult.summary;
    }
    return "accepted";
  }
  async function flush(r: Room) {
    while (r.row.status === "active" && r.row.stateSnapshot.next.type === "auto_continue") {
      const payload = { type: "auto_continue" } as const;
      const status = await step(
        r,
        {
          actorSeat: "system",
          commandId: randomUUID(),
          expectedCommitVersion: r.row.commitVersion,
          payload,
        },
        canonical(payload),
      );
      if (status !== "accepted") return false;
    }
    return true;
  }
  function ai(r: Room) {
    const { row } = r;
    if (
      closed ||
      r.aiPending ||
      row.status !== "active" ||
      row.mode !== "ai_practice" ||
      !acting(row.stateSnapshot).includes("B")
    )
      return;
    r.aiPending = true;
    setImmediate(async () => {
      const version = row.commitVersion;
      try {
        if (closed || rooms.get(row.id) !== r || row.status !== "active") return;
        const view = readMatch(row.stateSnapshot, { role: "player", seat: "B" });
        if (!("actions" in view) || (!view.prompt && !view.actions.length))
          throw Error("No AI input");
        const payload = chooseObserverInput(
          view,
          "B",
          row.aiDifficulty === "beginner" ? "beginner" : "tactical",
          policyStreams(view.observerVersion).B,
          policyFacts(row.stateSnapshot.config.content),
        );
        const reply = await submitCommand(row.id, "B", {
          matchId: row.id,
          commandId: randomUUID(),
          payload,
          ...(view.prompt
            ? { expectedPromptGeneration: view.prompt.generation }
            : { actionToken: envelope(r, "B").actionToken }),
        });
        if (reply.status !== "accepted") throw Error("AI input refused");
      } catch {
        await enqueue(row.id, async () => {
          if (
            !closed &&
            rooms.get(row.id) === r &&
            row.status === "active" &&
            row.commitVersion === version &&
            ++r.failures >= 3
          )
            await pause(r, "ai_policy_failure");
        }).catch(() => {});
      } finally {
        r.aiPending = false;
        if (rooms.get(row.id) === r) ai(r);
      }
    });
  }
  async function activate(
    row: MatchRow,
    events: PublicEvent[],
    summary: P.MatchResultSummary | null = null,
  ) {
    const r: Room = {
      published: new Map(),
      failures: 0,
      row,
      events,
      summary,
      clock: new Clock(row.timers),
      tokens: new Map(),
      aiPending: false,
    };

    if (row.status !== "active") return r;
    rooms.set(row.id, r);
    if (
      row.stateSnapshot.next.type === "decision" &&
      row.stateSnapshot.next.group.prompts.length > 1
    ) {
      for (const seat of ["A", "B", null] as const)
        r.published.set(seat ?? "spectator", canonical(envelope(r, seat)));
    }
    if (row.status === "active") {
      r.timer = setInterval(() => {
        if (closed || queues.has(row.id)) return;
        void enqueue(row.id, async () => {
          if (row.status !== "active" || rooms.get(row.id) !== r) return;
          if (row.stateSnapshot.next.type === "auto_continue") {
            if (await flush(r)) broadcast(r);
          } else if (await expired(r)) return;
          const timers = timersFor(r, row.stateSnapshot);
          if (row.status === "active" && (row.timers.A !== timers.A || row.timers.B !== timers.B)) {
            if (!(await repo.checkpointTimers({ ...guard(row), timers }))) {
              fenced(r);
              return;
            }
            row.timers = timers;
          }
          ai(r);
        }).catch(() => {});
      }, options.timerConfig?.tickIntervalMs ?? 1000);
      if (await flush(r)) ai(r);
    }
    return r;
  }
  async function checked(
    head: Pick<MatchRow, "id" | "writerLease" | "commitVersion">,
    writer: boolean,
  ) {
    const data = await repo.getMatchReplay(head.id);
    if (!data.match) fail(404);
    if (
      writer &&
      (head.writerLease !== data.match.writerLease ||
        head.commitVersion !== data.match.commitVersion ||
        data.match.status !== "active")
    )
      fail(409);
    const row = data.match;
    try {
      row.stateSnapshot = verify(row, data);
    } catch {
      if (writer) await repo.pauseMatchOnUnresolved({ ...guard(row), reason: "invalid_snapshot" });
      fail(409);
    }
    if (writer) {
      const latest = await repo.getHead(row.id);
      if (
        latest?.writerLease !== row.writerLease ||
        latest.commitVersion !== row.commitVersion ||
        latest.status !== row.status
      )
        fail(409);
      return activate(row, data.presentationEvents, data.result?.summary ?? null);
    }
    const tokens = readTokens.get(row.id) ?? new Map<string, Token>();
    for (const [token, t] of tokens)
      if (t.commitVersion !== row.commitVersion) tokens.delete(token);
    if (row.status === "active") readTokens.set(row.id, tokens);
    else readTokens.delete(row.id);
    const r: Room = {
      row,
      tokens,
      clock: new Clock(row.timers),
      events: data.presentationEvents,
      published: new Map(),
      failures: 0,
      aiPending: false,
      summary: data.result?.summary ?? null,
    };

    return r;
  }
  async function read(id: string) {
    const row = (await repo.getHead(id)) ?? fail(404);
    const r = rooms.get(id);
    if (
      r &&
      r.row.writerLease === row.writerLease &&
      r.row.commitVersion === row.commitVersion &&
      r.row.status === row.status
    )
      return r;
    if (r) fenced(r);
    return checked(row, false);
  }
  async function recover(id: string) {
    const current = (await repo.getHead(id)) ?? fail(404);
    if (current.status !== "active") return checked(current, false);
    const row = (await repo.claimWriterLease(id, randomUUID())) ?? fail(404);
    const r = await checked(row, true);
    for (const [key, t] of readTokens.get(id) ?? [])
      if (t.commitVersion === r.row.commitVersion) r.tokens.set(key, t);
    readTokens.delete(id);
    return r;
  }
  async function load(id: string) {
    return rooms.get(id) ?? recover(id);
  }
  async function submitCommand(id: string, seat: SeatId, raw: unknown) {
    const e = P.ClientCommandEnvelopeSchema.parse(raw);
    if (e.matchId !== id) fail();
    return enqueue(id, async () => {
      const reply = (status: P.BattleAck["status"], actionToken?: string) =>
        P.BattleAckSchema.parse({
          matchId: id,
          commandId: e.commandId,
          status,
          ...(actionToken ? { actionToken } : {}),
        });
      const intent = canonical(
        "actionToken" in e
          ? e.payload
          : { ...e.payload, expectedPromptGeneration: e.expectedPromptGeneration },
      );
      const saved = await repo.findCommandRecord(id, seat, e.commandId);
      if (saved) {
        const r = await read(id),
          { row } = r;
        const live = "actionToken" in e ? r.tokens.get(e.actionToken) : undefined;
        if (saved.normalizedIntent !== intent || (live && live.commitVersion !== saved.fromVersion))
          return reply("command_id_conflict");
        const current = envelope(r, seat);
        send.view(row, seat, current);
        return reply("idempotent_replay", current.actionToken);
      }
      const r = await load(id),
        { row } = r;
      if (row.status === "paused_unresolved") return reply("unresolved_ruling");
      if (row.status === "ended" || (await expired(r))) return reply("rejected");
      let version = row.commitVersion;
      if ("actionToken" in e) {
        const token = r.tokens.get(e.actionToken);
        if (
          !token ||
          token.matchId !== id ||
          token.seat !== seat ||
          token.observerVersion !== row.stateSnapshot.observerVersions[seat]
        )
          return reply("stale");
        version = token.commitVersion;
      }
      const status = await step(r, P.toEngineAdvanceInput(e, seat, version), intent);
      if (status === "accepted" && (await flush(r))) {
        broadcast(r);
        ai(r);
        return reply(status, envelope(r, seat).actionToken);
      }
      return reply(status);
    });
  }
  return {
    repo,
    submitCommand,
    async recoverAllActive() {
      for (const row of await repo.listAllActiveMatches()) {
        try {
          await enqueue(row.id, async () => {
            const existing = rooms.get(row.id);
            if (existing) fenced(existing);
            return recover(row.id);
          });
        } catch (error) {
          const latest = await repo.getMatchRecord(row.id);
          if (latest?.status === "active") throw error;
        }
      }
    },
    recoverMatch: (id: string) =>
      enqueue(id, async () => {
        const old = rooms.get(id);
        if (old) fenced(old);
        return (await recover(id)).row;
      }),
    findCreation(mode: P.MatchMode, user: string, key: string, intent: unknown) {
      return repo.findCreation(
        creationKey(mode, user, mode === "solo_mirror" ? user : null, key),
        digest(intent),
      );
    },
    async resume(id: string) {
      return enqueue(id, async () => {
        const row = (await repo.getMatchRecord(id)) ?? fail(404);
        if (row.status !== "paused_unresolved" || row.pauseReason !== "invalid_snapshot") fail(409);
        await checked(row, false);
        const resumed = (await repo.resumeVerified(guard(row))) ?? fail(409);
        await checked(resumed, true);
      });
    },
    async start(
      a: Player,
      b: Player | null,
      op: {
        mode: P.MatchMode;
        creationKey?: string;
        intent?: unknown;
        canStart?: () => boolean;
        roomCode?: string;
        spectators?: boolean;
        difficulty?: Difficulty;
        seed?: number;
        opponent?: P.DeckRecord;
      },
    ) {
      const id = randomUUID(),
        format = a.deck.format,
        opponent = b?.deck ?? op.opponent ?? a.deck;
      if (op.seed !== undefined && catalogNamespace !== "verification") fail(400);
      const entries = [a, b ?? { user: a.user, deck: opponent }];
      const participants = entries.map(({ user, deck }) => {
        if (
          deck.catalogNamespace !== catalogNamespace ||
          deck.contentVersion !== provider.catalog.contentVersion ||
          deck.format !== format
        )
          fail(409);
        return {
          id: deck.id,
          owner: user.userId,
          namespace: catalogNamespace,
          revision: deck.revision,
        };
      });
      const profile = requireProfile(provider, format);
      const rosters = { A: expandDeck(a.deck.cards), B: expandDeck(opponent.cards) };
      const material =
        materialize(profile.contentFor([...rosters.A, ...rosters.B]), profile.rules, rosters) ??
        fail(409);
      const config = {
        matchId: id,
        content: material.content,
        rules: material.rules,
        decks: material.rosters,
        random: {
          version: "xoshiro128ss-v1" as const,
          seed: splitMixSeed(op.seed ?? options.nextMatchSeed?.() ?? randomInt(2 ** 32)),
        },
      };
      const opening = createMatch(config);
      if (opening.status !== "candidate") fail(409);
      const { state } = opening,
        initial = options.timerConfig?.initialTimerSec ?? 900;
      const events = publicEvents(state, 0);
      const metadata = {
        id,
        contentVersion: provider.catalog.contentVersion,
        contentDigest: provider.digest,
        creationKey: creationKey(
          op.mode,
          a.user.userId,
          b?.user.userId ?? null,
          op.creationKey ?? id,
        ),
        mode: op.mode,
        format,
        roomCode: op.roomCode ?? null,
        allowSpectators: op.spectators ?? true,
        seatAUserId: a.user.userId,
        seatATrainerId: a.user.trainerId,
        seatAName: a.user.nickname,
        seatADeckName: a.deck.name,
        seatBUserId: b?.user.userId ?? null,
        seatBTrainerId: b?.user.trainerId ?? "AI",
        seatBName: b?.user.nickname ?? "AI",
        seatBDeckName: opponent.name,
        aiDifficulty: b ? null : (op.difficulty ?? "tactical"),
      };
      const frozen = {
        config,
        faces: Object.fromEntries(
          Object.keys(material.content.prints).map((id) => [
            id,
            profile.face(Number(id)) ?? fail(409),
          ]),
        ),
        timerSeconds: initial,
        intentDigest: digest(
          op.intent ?? {
            participants,
            format,
            roomCode: metadata.roomCode,
            spectators: metadata.allowSpectators,
          },
        ),
      };
      const row = await repo.createMatchRecord({
        ...(op.canStart ? { canStart: op.canStart } : {}),
        participants,
        match: {
          ...metadata,
          openingSnapshot: { ...frozen, checksum: openingChecksum(metadata, frozen) },
          status: "active",
          commitVersion: state.commitVersion,
          writerLease: randomUUID(),
          versionManifest: state.manifest,
          stateSnapshot: state,
          timers: { A: initial, B: initial },
        },
        ruleEvents: opening.events,
        presentationEvents: events,
      });
      if (row.id !== id) return row.id;
      await activate(row, events);
      return id;
    },
    async authorize(id: string, user: string, allowWatch = false, mirrorSeat?: SeatId) {
      const row = rooms.get(id)?.row ?? (await repo.getSummary(id)) ?? fail(404);
      const seat = seatFor(row, user, mirrorSeat);
      if (!seat && (!allowWatch || !row.allowSpectators)) fail(403);
      return seat;
    },
    view(id: string, user: string, spectate = false, mirrorSeat?: SeatId) {
      return enqueue(id, async () => {
        const row = rooms.get(id)?.row ?? (await repo.getSummary(id)) ?? fail(404);
        let seat = spectate ? null : seatFor(row, user, mirrorSeat);
        if (!seat && !row.allowSpectators) fail(403);
        const r = await read(id);
        if (
          seat &&
          !mirrorSeat &&
          row.mode === "solo_mirror" &&
          row.seatAUserId === user &&
          row.seatBUserId === user
        )
          seat = acting(r.row.stateSnapshot)[0] ?? seat;
        const projected = envelope(r, seat);
        return {
          matchMeta: { ...meta(r.row, user), seat },
          faces: {
            ...(r.summary ? visibleFaces(r.row.openingSnapshot.faces, r.summary) : {}),
            ...visibleFaces(r.row.openingSnapshot.faces, projected.view),
          },
          envelope: projected,
          ...(r.summary ? { result: r.summary } : {}),
        };
      });
    },
    publish: (id: string) => enqueue(id, async () => broadcast(await read(id))),
    concede: (id: string, seat: SeatId) =>
      enqueue(id, async () => {
        const r = await load(id);
        if (r.row.status !== "active" || (await expired(r))) fail(409);
        return finish(r, seat, "concede");
      }),
    async close() {
      closed = true;
      for (const r of rooms.values()) stop(r);
      await Promise.allSettled(queues.values());
      for (const r of rooms.values()) stop(r);
      rooms.clear();
      readTokens.clear();
    },
  };
}
export type Coordinator = ReturnType<typeof coordinator>;
