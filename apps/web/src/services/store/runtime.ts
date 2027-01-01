import { type Format } from "@open-poke-dojo/cards/client";
import { type BattleViewEnvelope } from "@open-poke-dojo/protocol";
import { ApiError, type ServerMatchMeta } from "../apiClient";
import { remoteClient } from "../remoteClient";
import { type StoreSet, type StoreGet } from "./types";

export class StoreRuntime {
  clientCmdSeq = 1;
  sessionGeneration = 0;
  matchMetaCache = new Map<string, ServerMatchMeta>();
  deckIdAliasMap = new Map<string, string>();
  expectedMatchIds = new Set<string>();
  lastObserverVersion = new Map<string, number>();
  pendingChallengeTarget: { trainerId: string; nickname: string; format: Format } | null = null;
  profilePatchQueue: Promise<unknown> = Promise.resolve();
  deckSyncQueue: Promise<unknown> = Promise.resolve();
  remoteHandlersRegistered = false;
  deckGeneration = 0;
  pendingDeckSyncs = 0;
  reading = 0;
  starting = false;
  constructor(
    private readonly set: StoreSet,
    private readonly get: StoreGet,
  ) {}
  beginSession(): number {
    this.sessionGeneration += 1;
    this.expectedMatchIds.clear();
    this.lastObserverVersion.clear();
    return this.sessionGeneration;
  }
  resetSessionRuntime(): void {
    this.matchMetaCache.clear();
    this.deckIdAliasMap.clear();
    this.expectedMatchIds.clear();
    this.lastObserverVersion.clear();
    this.pendingChallengeTarget = null;
    this.pendingDeckSyncs = 0;
  }
  acceptObserverVersion(
    envelope: Pick<BattleViewEnvelope, "matchId" | "observerRole" | "observerVersion">,
  ): boolean {
    const observerKey =
      envelope.matchId +
      ":" +
      (envelope.observerRole.role === "player" ? envelope.observerRole.seat : "public");
    const prevObs = this.lastObserverVersion.get(observerKey) ?? -1;
    if (envelope.observerVersion < prevObs) {
      return false;
    }
    this.lastObserverVersion.set(observerKey, envelope.observerVersion);
    return true;
  }
  nextClientCommandId(prefix: string): string {
    const id = `cli-${prefix}-${Date.now().toString(36)}-${this.clientCmdSeq}`;
    this.clientCmdSeq += 1;
    return id;
  }
  createRequestId(): string {
    if (typeof globalThis.crypto?.randomUUID === "function") {
      return globalThis.crypto.randomUUID();
    }
    if (typeof globalThis.crypto?.getRandomValues === "function") {
      const bytes = new Uint8Array(16);
      globalThis.crypto.getRandomValues(bytes);
      bytes[6] = ((bytes[6] ?? 0) & 0x0f) | 0x40;
      bytes[8] = ((bytes[8] ?? 0) & 0x3f) | 0x80;
      const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
      return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }
    return this.nextClientCommandId("req");
  }
  async retryLostResponse<T>(send: () => Promise<T>): Promise<T> {
    try {
      return await send();
    } catch (error) {
      if (error instanceof ApiError && error.status < 500) throw error;
      return send();
    }
  }
  resolveRemoteDeckId(localId: string): string {
    return this.deckIdAliasMap.get(localId) ?? localId;
  }
  enqueueProfileSync(fn: () => Promise<unknown>): void {
    const gen = this.sessionGeneration;
    const token = this.get().authToken;
    this.profilePatchQueue = this.profilePatchQueue
      .then(async () => {
        if (!this.isSessionCurrent(gen, token)) return;
        await fn();
      })
      .catch(() => undefined);
  }
  enqueueDeckSync(fn: () => Promise<unknown>): void {
    const gen = this.sessionGeneration;
    const token = this.get().authToken;
    const generation = this.deckGeneration;
    this.pendingDeckSyncs += 1;
    this.set({ deckSyncStatus: "saving", deckSyncError: null });
    this.deckSyncQueue = this.deckSyncQueue
      .then(async () => {
        if (!this.isSessionCurrent(gen, token) || generation !== this.deckGeneration) return;
        await fn();
        if (!this.isSessionCurrent(gen, token) || generation !== this.deckGeneration) return;
        this.pendingDeckSyncs = Math.max(0, this.pendingDeckSyncs - 1);
        if (this.pendingDeckSyncs === 0) {
          this.set({ deckSyncStatus: "saved", deckSyncError: null });
        }
      })
      .catch(async (error) => {
        if (!this.isSessionCurrent(gen, token)) return;
        // A stale patch must not be replayed against the winning revision.
        this.deckGeneration++;
        this.pendingDeckSyncs = 0;
        const message =
          error instanceof ApiError && error.status === 409
            ? "卡组已在其他页面修改，正在重新加载。"
            : error instanceof ApiError && error.status === 400
              ? "卡组内容未通过校验，已恢复最新已保存版本。"
              : "卡组保存失败，请检查网络。";
        this.set({
          toastMessage: message,
          deckSyncStatus: "error",
          deckSyncError: message,
        });
        await this.get().refreshDecks();
      });
  }
  leaveSpectateChannelIfActive(): void {
    const { spectatingMatchId, spectatingRoomCode } = this.get();
    if (spectatingMatchId || spectatingRoomCode) {
      remoteClient.emitSpectateLeave({
        ...(spectatingMatchId ? { matchId: spectatingMatchId } : {}),
        ...(spectatingRoomCode ? { roomCode: spectatingRoomCode } : {}),
      });
      if (spectatingMatchId) {
        this.expectedMatchIds.delete(spectatingMatchId);
      }
      remoteClient.setReconnectContext({
        matchId: this.get().onlineMatchId,
        spectateRoomCode: null,
      });
      this.set({ spectatingMatchId: null, spectatingRoomCode: null });
    }
  }
  isAuthorizedMatch(matchId: string, isSpectatorView: boolean): boolean {
    const state = this.get();
    if (state.lastResult?.matchId === matchId) return false;
    if (
      this.expectedMatchIds.has(matchId) ||
      state.onlineMatchId === matchId ||
      state.spectatingMatchId === matchId ||
      state.activeRoom?.matchId === matchId
    ) {
      return true;
    }
    if (isSpectatorView && state.spectatingRoomCode !== null && !state.spectatingMatchId) {
      return true;
    }
    return false;
  }
  isSessionCurrent(gen: number, token: string | null): boolean {
    return gen === this.sessionGeneration && token === this.get().authToken;
  }
}
