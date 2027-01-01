import { type SeatId } from "@open-poke-dojo/engine";
import {
  type BattleViewEnvelope,
  type ClientCommandEnvelope,
  type MatchResultSummary,
  type PublicCardFaces,
} from "@open-poke-dojo/protocol";
import { apiClient, type CommandResponse, type ServerMatchMeta } from "../apiClient";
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

export class RemoteBattle {
  private mirrorCommand:
    | {
        matchId: string;
        result?: { summary: MatchResultSummary; faces: PublicCardFaces };
      }
    | undefined;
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
  }
  applyRemoteBattleResult(summary: MatchResultSummary, faces: PublicCardFaces): void {
    if (this.get().lastResult?.matchId === summary.matchId) return;
    applyRemoteBattleResult(this.ctx, summary, faces);
  }
  receiveBattleResult(summary: MatchResultSummary, faces: PublicCardFaces): void {
    // A mirror command reads its authoritative view over HTTP. A faster socket
    // result would revoke that view's authorization and drop the final action.
    if (this.mirrorCommand?.matchId === summary.matchId) {
      this.mirrorCommand.result = { summary, faces };
      return;
    }
    this.applyRemoteBattleResult(summary, faces);
  }
  registerRemoteHandlersOnce(): void {
    if (this.runtime.remoteHandlersRegistered) return;
    this.runtime.remoteHandlersRegistered = true;
    remoteClient.setHandlers({ ...battleHandlers(this.ctx), ...socialHandlers(this.ctx) });
  }
  async refreshBoard(id: string, seat?: SeatId) {
    const ticket = ++this.runtime.reading,
      gen = this.runtime.sessionGeneration,
      token = this.get().authToken;
    const response = await apiClient.getMatchView(id, seat);
    if (
      ticket !== this.runtime.reading ||
      !this.runtime.isSessionCurrent(gen, token) ||
      this.get().activeMatch?.matchId !== id
    )
      return;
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
  ) {
    if (mirror && ack.finalView) {
      const { envelope, matchMeta, faces, result } = ack.finalView;
      ++this.runtime.reading;
      this.applyRemoteBattleView(envelope, matchMeta, undefined, faces);
      this.applyRemoteBattleResult(result, faces);
    } else if (viaHttp || ack.status === "stale")
      await this.refreshBoard(ack.matchId, mirror && !this.get().soloAutoSwitch ? seat : undefined);
  }
  async send(seat: SeatId, cmd: ClientCommandEnvelope) {
    const current = this.get().activeMatch;
    if (!this.canSend(current, seat)) return false;
    const gen = this.runtime.sessionGeneration,
      token = this.get().authToken;
    const mirror = current.mode === "solo_mirror";
    if (mirror) this.mirrorCommand = { matchId: cmd.matchId };
    this.set({ commandPending: true });
    try {
      const { ack, viaHttp }: { ack: CommandResponse; viaHttp: boolean } = mirror
        ? {
            ack: await this.runtime.retryLostResponse(() =>
              apiClient.submitMatchCommand(cmd.matchId, cmd, seat),
            ),
            viaHttp: true,
          }
        : await remoteClient.sendBattleCommand(cmd);
      if (
        !this.runtime.isSessionCurrent(gen, token) ||
        this.get().activeMatch?.matchId !== cmd.matchId
      )
        return false;
      await this.syncCommandView(ack, viaHttp, mirror, seat);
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
      if (this.runtime.isSessionCurrent(gen, token)) {
        await this.refreshBoard(cmd.matchId).catch(() => undefined);
        this.set({ matchError: "指令发送失败，请检查网络连接" });
      }
      return false;
    } finally {
      const fallback = this.mirrorCommand?.result;
      this.mirrorCommand = undefined;
      this.set({ commandPending: false });
      if (fallback && this.runtime.isSessionCurrent(gen, token)) {
        this.applyRemoteBattleResult(fallback.summary, fallback.faces);
      }
    }
  }
}
