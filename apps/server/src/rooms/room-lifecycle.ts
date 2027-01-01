import { randomUUID } from "node:crypto";
import { type MatchRow } from "@open-poke-dojo/database";
import { canonical, type SeatId } from "@open-poke-dojo/engine";
import * as P from "@open-poke-dojo/protocol";
import type { EngineSession } from "./engine-session.js";
import { chooseObserverInput, policyFacts, policyStreams } from "@open-poke-dojo/simulator";
import { fail } from "../sessions/failure.js";
import { verify } from "./recovery.js";
import { Clock, acting } from "./timers.js";
import { terminalReason, type PublicEvent } from "./summary.js";
import type { Room, Token } from "./runtime-types.js";
import { RoomRuntime } from "./runtime.js";
export class RoomLifecycle extends RoomRuntime {
  ai(r: Room) {
    const { row } = r;
    if (
      this.closed ||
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
        if (this.closed || this.rooms.get(row.id) !== r || row.status !== "active") return;
        const view = r.views.B;
        if (!view.prompt && !view.actions.length) throw Error("No AI input");
        const payload = chooseObserverInput(
          view,
          "B",
          row.aiDifficulty === "beginner" ? "beginner" : "tactical",
          policyStreams(view.observerVersion).B,
          policyFacts(r.context.config.content),
        );
        const reply = await this.submitCommand(row.id, "B", {
          matchId: row.id,
          commandId: randomUUID(),
          payload,
          ...(view.prompt
            ? { expectedPromptGeneration: view.prompt.generation }
            : { actionToken: this.envelope(r, "B").actionToken }),
        });
        if (reply.status !== "accepted") throw Error("AI input refused");
      } catch {
        await this.enqueue(row.id, async () => {
          if (
            !this.closed &&
            this.rooms.get(row.id) === r &&
            row.status === "active" &&
            row.commitVersion === version &&
            ++r.failures >= 3
          )
            await this.pause(r, "ai_policy_failure");
        }).catch(() => {});
      } finally {
        r.aiPending = false;
        if (this.rooms.get(row.id) === r) this.ai(r);
      }
    });
  }
  async activate(
    row: MatchRow,
    session: EngineSession,
    events: PublicEvent[],
    summary: P.MatchResultSummary | null = null,
  ) {
    const r: Room = {
      ...session,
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
    this.rooms.set(row.id, r);
    if (
      row.stateSnapshot.next.type === "decision" &&
      row.stateSnapshot.next.group.prompts.length > 1
    ) {
      for (const seat of ["A", "B", null] as const)
        r.published.set(seat ?? "spectator", this.signature(r, this.envelope(r, seat)));
    }
    if (row.status === "active") {
      r.timer = setInterval(() => {
        if (this.closed || this.queues.has(row.id)) return;
        void this.enqueue(row.id, async () => {
          if (row.status !== "active" || this.rooms.get(row.id) !== r) return;
          if (row.stateSnapshot.next.type === "auto_continue") {
            if (await this.flush(r)) this.broadcast(r);
          } else if (await this.expired(r)) return;
          const timers = this.timersFor(r, row.stateSnapshot);
          if (row.status === "active" && (row.timers.A !== timers.A || row.timers.B !== timers.B)) {
            if (!(await this.repo.checkpointTimers({ ...this.guard(row), timers }))) {
              this.fenced(r);
              return;
            }
            row.timers = timers;
          }
          this.ai(r);
        }).catch(() => {});
      }, this.options.timerConfig?.tickIntervalMs ?? 1000);
      if (await this.flush(r)) this.ai(r);
    }
    return r;
  }
  async checked(head: Pick<MatchRow, "id" | "writerLease" | "commitVersion">, writer: boolean) {
    const data = await this.repo.getMatchReplay(head.id);
    if (!data.match) fail(404);
    if (
      writer &&
      (head.writerLease !== data.match.writerLease ||
        head.commitVersion !== data.match.commitVersion ||
        data.match.status !== "active")
    )
      fail(409);
    const row = data.match;
    let session: EngineSession;
    try {
      const restored = verify(row, data);
      row.stateSnapshot = restored.state;
      session = restored.session;
    } catch {
      if (writer)
        await this.repo.pauseMatchOnUnresolved({ ...this.guard(row), reason: "invalid_snapshot" });
      fail(409);
    }
    const summary = data.result
      ? {
          ...data.result.summary,
          reason: terminalReason(row.stateSnapshot, data.result.winner, data.result.reason),
        }
      : null;
    if (writer) {
      const latest = await this.repo.getHead(row.id);
      if (
        latest?.writerLease !== row.writerLease ||
        latest.commitVersion !== row.commitVersion ||
        latest.status !== row.status
      )
        fail(409);
      return this.activate(row, session, data.presentationEvents, summary);
    }
    return this.readOnlyRoom(row, session, data.presentationEvents, summary);
  }
  private readOnlyRoom(
    row: MatchRow,
    session: EngineSession,
    events: PublicEvent[],
    summary: P.MatchResultSummary | null,
  ) {
    const tokens = this.readTokens.get(row.id) ?? new Map<string, Token>();
    for (const [token, t] of tokens)
      if (t.commitVersion !== row.commitVersion) tokens.delete(token);
    if (row.status === "active") this.readTokens.set(row.id, tokens);
    else this.readTokens.delete(row.id);
    const r: Room = {
      ...session,
      row,
      tokens,
      clock: new Clock(row.timers),
      events,
      published: new Map(),
      failures: 0,
      aiPending: false,
      summary,
    };

    return r;
  }
  async read(id: string) {
    const row = (await this.repo.getHead(id)) ?? fail(404);
    const r = this.rooms.get(id);
    if (
      r &&
      r.row.writerLease === row.writerLease &&
      r.row.commitVersion === row.commitVersion &&
      r.row.status === row.status
    )
      return r;
    if (r) this.fenced(r);
    return this.checked(row, false);
  }
  async recover(id: string) {
    const current = (await this.repo.getHead(id)) ?? fail(404);
    if (current.status !== "active") return this.checked(current, false);
    const row = (await this.repo.claimWriterLease(id, randomUUID())) ?? fail(404);
    const r = await this.checked(row, true);
    for (const [key, t] of this.readTokens.get(id) ?? [])
      if (t.commitVersion === r.row.commitVersion) r.tokens.set(key, t);
    this.readTokens.delete(id);
    return r;
  }
  async load(id: string) {
    return this.rooms.get(id) ?? this.recover(id);
  }
  async submitCommand(id: string, seat: SeatId, raw: unknown, httpUser?: string) {
    const e = P.ClientCommandEnvelopeSchema.parse(raw);
    if (e.matchId !== id) fail();
    return this.enqueue(id, async () => {
      const reply = (status: P.BattleAck["status"], actionToken?: string) =>
        P.BattleAckSchema.parse({
          matchId: id,
          commandId: e.commandId,
          status,
          ...(actionToken ? { actionToken } : {}),
        });
      // Only the authenticated HTTP caller may receive a private mirror projection.
      // Use the committed room before eviction forces a full log verification.
      const accepted = (r: Room, status: "accepted" | "idempotent_replay") => {
        if (
          httpUser &&
          r.summary &&
          r.row.mode === "solo_mirror" &&
          httpUser === r.row.seatAUserId &&
          httpUser === r.row.seatBUserId
        ) {
          return { ...reply(status), finalView: this.projectedView(r, httpUser, seat) };
        }
        return reply(status, this.envelope(r, seat).actionToken);
      };
      const intent = canonical(
        "actionToken" in e
          ? e.payload
          : { ...e.payload, expectedPromptGeneration: e.expectedPromptGeneration },
      );
      const saved = await this.repo.findCommandRecord(id, seat, e.commandId);
      if (saved) {
        const r = await this.read(id),
          { row } = r;
        const live = "actionToken" in e ? r.tokens.get(e.actionToken) : undefined;
        if (saved.normalizedIntent !== intent || (live && live.commitVersion !== saved.fromVersion))
          return reply("command_id_conflict");
        const current = this.envelope(r, seat);
        this.send.view(row, seat, current);
        return accepted(r, "idempotent_replay");
      }
      const r = await this.load(id),
        { row } = r;
      if (row.status === "paused_unresolved") return reply("unresolved_ruling");
      if (row.status === "ended" || (await this.expired(r))) return reply("rejected");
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
      const status = await this.step(r, P.toEngineAdvanceInput(e, seat, version), intent);
      if (status === "accepted" && (await this.flush(r))) {
        this.broadcast(r);
        this.ai(r);
        return accepted(r, status);
      }
      return reply(status);
    });
  }
}
