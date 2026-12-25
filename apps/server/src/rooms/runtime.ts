import { randomBytes, randomUUID } from "node:crypto";
import { matchRepository, type MatchRow, type DojoDatabase } from "@open-poke-dojo/database";
import {
  advanceMatch,
  canonical,
  other,
  withBehaviorSet,
  type SeatId,
  type AdvanceInput,
} from "@open-poke-dojo/engine";
import * as P from "@open-poke-dojo/protocol";
import { DEFAULT_RULES_BEHAVIORS } from "@open-poke-dojo/rules";
import type { ContentProvider } from "../content.js";
import { fail } from "../sessions/failure.js";
import { terminalSnapshot } from "./recovery.js";
import { publicEvents, result } from "./summary.js";
import type { Room, Token, Options, Delivery } from "./runtime-types.js";

// Database transitions and their delivery must always agree on the behavior set.
export abstract class RoomRuntime {
  readonly repo: ReturnType<typeof matchRepository>;
  readonly rooms = new Map<string, Room>();
  readonly queues = new Map<string, Promise<unknown>>();
  readonly readTokens = new Map<string, Map<string, Token>>();
  closed = false;
  constructor(
    database: DojoDatabase,
    readonly options: Options,
    readonly send: Delivery,
    readonly provider: ContentProvider,
  ) {
    this.repo = matchRepository(database, this.catalogNamespace === "verification");
  }
  get catalogNamespace() {
    return this.provider.catalog.catalogNamespace;
  }
  creationKey(mode: P.MatchMode, a: string, b: string | null, key: string) {
    return canonical([this.catalogNamespace, mode, a, b, key]);
  }
  abstract read(id: string): Promise<Room>;
  enqueue<T>(id: string, fn: () => Promise<T>) {
    const work = (this.queues.get(id) ?? Promise.resolve()).then(fn, fn);
    this.queues.set(id, work);
    const done = () => {
      if (this.queues.get(id) === work) this.queues.delete(id);
    };
    void work.then(done, done);
    return work;
  }
  envelope(r: Room, seat: SeatId | null) {
    const { row } = r;
    const e = withBehaviorSet(DEFAULT_RULES_BEHAVIORS, () =>
      P.buildBattleViewEnvelope(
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
      ),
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
  timersFor(r: Room, state: MatchRow["stateSnapshot"]) {
    const now = r.clock.seconds,
      previous = r.row.stateSnapshot.next,
      next = state.next;
    if (next.type !== "decision" || next.group.prompts.length < 2) return now;
    const same = previous.type === "decision" && previous.group.opened === next.group.opened;
    return { ...now, sealedDisplay: same ? (r.row.timers.sealedDisplay ?? now) : now };
  }
  broadcast(r: Room) {
    for (const seat of ["A", "B", null] as const) {
      if (seat === "B" && !r.row.seatBUserId) continue;
      const e = this.envelope(r, seat),
        key = seat ?? "spectator",
        signature = canonical(e);
      if (r.published.get(key) === signature) continue;
      r.published.set(key, signature);
      this.send.view(r.row, seat, e);
    }
    if (r.summary) {
      this.rooms.delete(r.row.id);
      this.send.end(r.row, r.summary);
    }
  }
  async durable<T>(r: Room, write: () => Promise<T>) {
    try {
      return await write();
    } catch (err) {
      this.fenced(r);
      throw err;
    }
  }
  async pause(r: Room, code: string) {
    const reason = JSON.stringify({
      code,
      window: r.row.stateSnapshot.window,
      turn: r.row.stateSnapshot.turn,
      version: r.row.commitVersion,
    });
    if (
      !(await this.durable(r, () =>
        this.repo.pauseMatchOnUnresolved({ ...this.guard(r.row), reason }),
      ))
    )
      return this.fenced(r);
    this.stop(r);
    r.row.status = "paused_unresolved";
    r.row.pauseReason = reason;
    this.broadcast(r);
    this.send.pause(r.row);
    return "unresolved_ruling" as const;
  }
  guard(row: MatchRow) {
    return {
      matchId: row.id,
      expectedCommitVersion: row.commitVersion,
      writerLease: row.writerLease,
    };
  }
  stop(r: Room) {
    clearInterval(r.timer);
    r.tokens.clear();
  }
  fenced(r: Room) {
    this.stop(r);
    this.rooms.delete(r.row.id);
    return "stale" as const;
  }
  async finish(r: Room, loser: SeatId | null, reason: "timeout" | "concede") {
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
      !(await this.durable(r, () =>
        this.repo.commitTerminalOverride({
          input,
          stateSnapshot,
          normalizedIntent: canonical(input.payload),
          ...this.guard(r.row),
          concededBy: reason === "concede" ? loser : null,
          timers: r.clock.seconds,
          terminalResult,
        }),
      ))
    ) {
      this.fenced(r);
      fail(409);
    }
    this.stop(r);
    r.row.stateSnapshot = stateSnapshot;
    r.row.commitVersion = stateSnapshot.commitVersion;
    r.row.timers = r.clock.seconds;
    r.row.status = "ended";
    r.row.endedAt = new Date();
    r.summary = terminalResult.summary;
    this.broadcast(r);
    return { result: r.summary, faces: terminalResult.faces };
  }
  async expired(r: Room) {
    const out = r.clock.charge(r.row.stateSnapshot);
    if (!out.length) return false;
    await this.finish(r, out.length === 1 ? out[0]! : null, "timeout");
    return true;
  }
  async step(
    r: Room,
    input: AdvanceInput,
    normalizedIntent: string,
  ): Promise<P.BattleAck["status"]> {
    const { row } = r;
    const next = advanceMatch(row.stateSnapshot, input, DEFAULT_RULES_BEHAVIORS);
    if (next.status === "unresolved_ruling") return this.pause(r, "unresolved_ruling");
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
    const timers = this.timersFor(r, state);
    const { outcome } = await this.durable(r, async () => {
      const committed = await this.repo.commitMatchTransition({
        ...this.guard(row),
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
        ...(this.options.beforeCommitHook
          ? { beforeCommitHook: this.options.beforeCommitHook }
          : {}),
      });
      if (committed.outcome === "committed") await this.options.afterCommitHook?.();
      return committed;
    });
    if (outcome !== "committed") {
      this.fenced(r);
      if (outcome === "idempotent_replay" && actor !== "system") {
        const current = await this.read(row.id);
        this.send.view(current.row, actor, this.envelope(current, actor));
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
      this.stop(r);
      row.status = "ended";
      row.endedAt = new Date();
      r.summary = terminalResult.summary;
    }
    return "accepted";
  }
  async flush(r: Room) {
    while (r.row.status === "active" && r.row.stateSnapshot.next.type === "auto_continue") {
      const payload = { type: "auto_continue" } as const;
      const status = await this.step(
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
}
