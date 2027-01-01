import { type SeatId } from "@open-poke-dojo/engine";
import {
  type BattleViewEnvelope,
  type ClientCommandEnvelope,
  type MatchResultSummary,
  type PublicCardFaces,
} from "@open-poke-dojo/protocol";
import { ApiError, apiClient, type CommandResponse, type ServerMatchMeta } from "../apiClient";
import type { MatchSnapshot } from "../matchView";
import { remoteClient } from "../remoteClient";
import {
  PAUSED_RULING_MESSAGE,
  type AppRoute,
  type StoreSet,
  type StoreGet,
  type StoreContext,
} from "./types";
import type { StoreRuntime } from "./runtime";
import { applyRemoteBattleView } from "./remoteView";
import { applyRemoteBattleResult } from "./remoteResult";
import { battleHandlers, socialHandlers } from "./remoteHandlers";

interface Pending {
  id: string;
  mirror: boolean;
  controller: AbortController;
  timer?: ReturnType<typeof setTimeout>;
  result?: { summary: MatchResultSummary; faces: PublicCardFaces };
}
async function bounded<T>(
  parent: AbortSignal | undefined,
  run: (signal: AbortSignal) => Promise<T>,
) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, 8000);
  parent?.addEventListener("abort", abort, { once: true });
  try {
    parent?.throwIfAborted();
    const cancelled = new Promise<never>((_, reject) => {
      controller.signal.addEventListener("abort", () => reject(controller.signal.reason), {
        once: true,
      });
    });
    return await Promise.race([run(controller.signal), cancelled]);
  } finally {
    clearTimeout(timer);
    parent?.removeEventListener("abort", abort);
  }
}
export class RemoteBattle {
  private pending: Pending | undefined;
  private recovery: ReturnType<typeof setTimeout> | undefined;
  private recovering: { id: string; controller: AbortController; generation: number } | undefined;
  constructor(
    private readonly set: StoreSet,
    private readonly get: StoreGet,
    private readonly runtime: StoreRuntime,
  ) {}
  private get ctx(): StoreContext {
    return { set: this.set, get: this.get, runtime: this.runtime, battle: this };
  }
  applyRemoteBattleView(
    envelope: BattleViewEnvelope,
    metaOverride: ServerMatchMeta | null | undefined,
    forceRoute: AppRoute | undefined,
    faces: PublicCardFaces,
  ): void {
    applyRemoteBattleView(this.ctx, envelope, metaOverride, forceRoute, faces);
    const active = this.get().activeMatch;
    if (
      active?.matchId === envelope.matchId &&
      active.ended &&
      this.get().lastResult?.matchId !== active.matchId
    )
      this.scheduleRecovery(active.matchId, 600);
  }
  private scheduleRecovery(id: string, delay: number) {
    clearTimeout(this.recovery);
    const gen = this.runtime.sessionGeneration;
    this.recovery = setTimeout(() => {
      if (gen === this.runtime.sessionGeneration) this.recoverResult(id);
    }, delay);
  }
  recoverResult(id: string) {
    const { activeMatch, lastResult } = this.get();
    if (activeMatch?.matchId !== id || lastResult?.matchId === id) return;
    clearTimeout(this.recovery);
    const gen = this.runtime.sessionGeneration;
    if (this.recovering?.id === id && this.recovering.generation === gen) return;
    this.recovering?.controller.abort();
    const recovery = { id, controller: new AbortController(), generation: gen };
    this.recovering = recovery;
    const seat = activeMatch.mode === "solo_mirror" ? activeMatch.activeSeat : undefined;
    void this.refreshBoard(id, seat, recovery.controller.signal)
      .catch((error: unknown) => {
        if (recovery.controller.signal.aborted || (error instanceof ApiError && error.status < 500))
          return;
        if (
          gen === this.runtime.sessionGeneration &&
          this.get().activeMatch?.matchId === id &&
          this.get().lastResult?.matchId !== id
        )
          this.scheduleRecovery(id, 4000);
      })
      .finally(() => {
        if (this.recovering === recovery) this.recovering = undefined;
      });
  }
  applyRemoteBattleResult(summary: MatchResultSummary, faces: PublicCardFaces): void {
    if (this.get().lastResult?.matchId === summary.matchId) return;
    const active = this.get().activeMatch;
    if (active && active.matchId !== summary.matchId) return;
    applyRemoteBattleResult(this.ctx, summary, faces);
    if (this.get().lastResult?.matchId !== summary.matchId) return;
    ++this.runtime.reading;
    clearTimeout(this.recovery);
    this.recovering?.controller.abort();
    const pending = this.pending;
    if (pending?.id === summary.matchId) {
      clearTimeout(pending.timer);
      this.pending = undefined;
      pending.controller.abort();
      this.set({ commandPending: false });
    }
  }
  receiveBattleResult(summary: MatchResultSummary, faces: PublicCardFaces): void {
    const pending = this.pending;
    // Give the final private view a short head start over fallback to a public result.
    if (pending?.mirror && pending.id === summary.matchId) {
      if (pending.result) return;
      pending.result = { summary, faces };
      const gen = this.runtime.sessionGeneration;
      pending.timer = setTimeout(() => {
        if (this.pending === pending && gen === this.runtime.sessionGeneration)
          this.applyRemoteBattleResult(summary, faces);
      }, 250);
      return;
    }
    this.applyRemoteBattleResult(summary, faces);
  }
  registerRemoteHandlersOnce(): void {
    if (this.runtime.remoteHandlersRegistered) return;
    this.runtime.remoteHandlersRegistered = true;
    remoteClient.setHandlers({ ...battleHandlers(this.ctx), ...socialHandlers(this.ctx) });
  }
  async refreshBoard(id: string, seat?: SeatId, signal?: AbortSignal) {
    const ticket = ++this.runtime.reading,
      gen = this.runtime.sessionGeneration,
      token = this.get().authToken;
    const response = await bounded(signal, (req) => apiClient.getMatchView(id, seat, req));
    const active = this.get().activeMatch;
    const role = response.envelope.observerRole;
    if (!active || active.matchId !== id) return;
    if (active.isSpectator ? role.role !== "spectator" : role.role !== "player") return;
    const expectedSeat = active.mode === "solo_mirror" ? seat : active.activeSeat;
    if (role.role === "player" && expectedSeat && role.seat !== expectedSeat) return;
    if (
      response.envelope.matchId !== id ||
      response.matchMeta.matchId !== id ||
      (response.result && response.result.matchId !== id)
    )
      return;
    if (ticket !== this.runtime.reading || !this.runtime.isSessionCurrent(gen, token)) return;
    this.applyRemoteBattleView(response.envelope, response.matchMeta, undefined, response.faces);
    if (response.result) this.applyRemoteBattleResult(response.result, response.faces);
  }
  private canSend(current: MatchSnapshot | null, seat: SeatId): current is MatchSnapshot {
    if (
      !current ||
      current.activeSeat !== seat ||
      current.ended ||
      current.isSpectator ||
      this.get().commandPending ||
      this.get().pausedReason
    )
      return false;
    return true;
  }
  private async syncCommandView(
    ack: CommandResponse,
    viaHttp: boolean,
    mirror: boolean,
    seat: SeatId,
    signal: AbortSignal,
  ) {
    if (ack.finalView) {
      const { envelope, matchMeta, faces, result } = ack.finalView;
      if (
        envelope.matchId !== ack.matchId ||
        matchMeta.matchId !== ack.matchId ||
        result.matchId !== ack.matchId ||
        matchMeta.seat !== seat ||
        envelope.observerRole.role !== "player" ||
        envelope.observerRole.seat !== seat
      )
        throw Error("Invalid final view");
      ++this.runtime.reading;
      this.applyRemoteBattleView(envelope, matchMeta, undefined, faces);
      this.applyRemoteBattleResult(result, faces);
    } else if (viaHttp || ack.status === "stale")
      await this.refreshBoard(
        ack.matchId,
        mirror && !this.get().soloAutoSwitch ? seat : undefined,
        signal,
      );
  }
  private async recoverCommand(
    pending: Pending,
    seat: SeatId,
    valid: () => boolean,
    received: boolean,
  ) {
    const { signal } = pending.controller;
    const waiting = () => valid() && !signal.aborted && !pending.result;
    if (!received && waiting())
      await this.refreshBoard(pending.id, pending.mirror ? seat : undefined, signal).catch(
        () => undefined,
      );
    if (waiting()) this.set({ matchError: "指令发送失败，请检查网络连接" });
  }
  private submit(pending: Pending, seat: SeatId, cmd: ClientCommandEnvelope) {
    const {
      controller: { signal },
      mirror,
    } = pending;
    return bounded(signal, async (req) =>
      mirror
        ? {
            ack: await this.runtime.retryLostResponse(() => {
              req.throwIfAborted();
              if (pending.result) throw Error("Already settled");
              return apiClient.submitMatchCommand(cmd.matchId, cmd, seat, req);
            }),
            viaHttp: true,
          }
        : remoteClient.sendBattleCommand(cmd, req),
    );
  }
  async send(seat: SeatId, cmd: ClientCommandEnvelope) {
    const current = this.get().activeMatch;
    if (!this.canSend(current, seat) || current.matchId !== cmd.matchId) return false;
    const gen = this.runtime.sessionGeneration,
      token = this.get().authToken;
    const mirror = current.mode === "solo_mirror";
    const pending: Pending = { id: cmd.matchId, mirror, controller: new AbortController() };
    const { signal } = pending.controller;
    this.pending = pending;
    const valid = () =>
      this.runtime.isSessionCurrent(gen, token) && this.get().activeMatch?.matchId === cmd.matchId;
    const settled = () => valid() && this.get().lastResult?.matchId === cmd.matchId;
    this.set({ commandPending: true });
    let received = false;
    try {
      const { ack, viaHttp } = await this.submit(pending, seat, cmd);
      if (!valid() || signal.aborted) return settled();
      if (ack.matchId !== cmd.matchId || ack.commandId !== cmd.commandId)
        throw Error("Unexpected command receipt");
      received = true;
      if (!pending.result || ack.finalView)
        await this.syncCommandView(ack, viaHttp, mirror, seat, signal);
      if (!valid() || signal.aborted) return settled();
      if (ack.status !== "accepted" && ack.status !== "idempotent_replay") {
        this.set({
          matchError: ack.status === "stale" ? "对局已更新，请重新选择" : "操作未通过规则校验",
          ...(ack.status === "unresolved_ruling" ? { pausedReason: PAUSED_RULING_MESSAGE } : {}),
        });
        return false;
      }
      this.set({ matchError: null });
      return true;
    } catch {
      await this.recoverCommand(pending, seat, valid, received);
      return settled();
    } finally {
      clearTimeout(pending.timer);
      if (this.pending === pending) {
        this.pending = undefined;
        this.set({ commandPending: false });
        if (pending.result && valid())
          this.applyRemoteBattleResult(pending.result.summary, pending.result.faces);
      }
    }
  }
}
