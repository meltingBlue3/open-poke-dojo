import { catalogScope } from "../catalog";
import { type ClientCommandEnvelope } from "@open-poke-dojo/protocol";
import { ApiError, apiClient } from "../apiClient";
import { remoteClient } from "../remoteClient";
import { checkDeckForPlay, formatLabel } from "../../utils/deckHelpers";
import { type DojoStoreState, type StoreContext } from "./types";

function createStartMatch({
  set,
  get,
  runtime,
  battle,
}: StoreContext): DojoStoreState["startMatch"] {
  return (params) => {
    const state = get();
    const { mode, format, deckAId, deckBId, aiDifficulty = "tactical" } = params;
    if (!state.authToken || !state.serverOnline) {
      set({ toastMessage: "请先连接对战服务器。" });
      return false;
    }
    if (runtime.starting || state.commandPending) return false;

    const resolvedDeckAId = runtime.resolveRemoteDeckId(deckAId);
    const deckA = state.decks.find((d) => d.id === deckAId || d.id === resolvedDeckAId);
    if (!deckA) {
      set({
        matchError: "未找到我方出战卡组",
        toastMessage: "未找到我方出战卡组，请先选择合法 60 张卡组",
      });
      return false;
    }
    const legA = checkDeckForPlay(deckA, format);
    if (!legA.legal) {
      const msg = `我方卡组「${deckA.name}」不符合${formatLabel(format)}：${legA.reasons[0] ?? "规则校验未通过"}`;
      set({ matchError: msg, toastMessage: msg });
      return false;
    }

    const resolvedDeckBId = runtime.resolveRemoteDeckId(deckBId);
    const deckB = state.decks.find((d) => d.id === deckBId || d.id === resolvedDeckBId);
    if (!deckB) {
      const msg = "所选对手卡组已不可用，请重新选择。";
      set({ matchError: msg, toastMessage: msg });
      return false;
    }
    const legB = checkDeckForPlay(deckB, format);
    if (!legB.legal) {
      const msg = `对手卡组「${deckB.name}」不符合${formatLabel(format)}：${legB.reasons[0] ?? "规则校验未通过"}`;
      set({ matchError: msg, toastMessage: msg });
      return false;
    }
    if (state.activeMatch && !state.activeMatch.ended && !state.activeMatch.isSpectator) {
      set({ pendingMatchRequest: params });
      return false;
    }
    runtime.leaveSpectateChannelIfActive();
    runtime.starting = true;
    const token = state.authToken,
      gen = runtime.sessionGeneration,
      requestId = runtime.createRequestId();
    const generation = runtime.deckGeneration;
    battle.registerRemoteHandlersOnce();
    set({ pendingMatchRequest: null, matchError: null, pausedReason: null });
    void (async () => {
      try {
        await runtime.deckSyncQueue;
        if (!runtime.isSessionCurrent(gen, token) || generation !== runtime.deckGeneration) return;
        await remoteClient.ensureConnected(token);
        if (!runtime.isSessionCurrent(gen, token)) return;
        const A = { deckId: runtime.resolveRemoteDeckId(deckA.id), revision: deckA.revision };
        const B = { deckId: runtime.resolveRemoteDeckId(deckB.id), revision: deckB.revision };
        const res = await runtime.retryLostResponse(() =>
          mode === "solo_mirror"
            ? apiClient.startMirror({
                ...catalogScope(),
                format,
                A,
                B,
                requestId,
                spectators: false,
              })
            : apiClient.startAiMatch({
                deckId: A.deckId,
                format,
                opponentDeckId: B.deckId,
                aiDifficulty,
                requestId,
              }),
        );
        if (!runtime.isSessionCurrent(gen, token)) return;
        runtime.expectedMatchIds.add(res.matchId);
        battle.applyRemoteBattleView(res.envelope, res.matchMeta, undefined, res.faces);
        if (mode !== "solo_mirror") remoteClient.joinBattle(res.matchId);
      } catch (error) {
        if (!runtime.isSessionCurrent(gen, token)) return;
        if (error instanceof ApiError && error.status === 409) await get().refreshDecks();
        const message = "开局失败，请检查卡组版本、可用组合和网络连接。";
        set({ matchError: message, toastMessage: message });
      } finally {
        runtime.starting = false;
      }
    })();
    return true;
  };
}

function createConfirmReplaceMatch({
  set,
  get,
  runtime,
  battle,
}: StoreContext): DojoStoreState["confirmReplaceMatch"] {
  return () => {
    const { pendingMatchRequest: pending, activeMatch: cur, authToken } = get();
    if (!pending || runtime.starting) return;
    set({ pendingMatchRequest: null });
    if (!cur || cur.ended || cur.isSpectator) {
      get().startMatch(pending);
      return;
    }
    // Keep the old match recoverable until its concession is acknowledged.
    const gen = runtime.sessionGeneration;
    const seat = cur.mode === "solo_mirror" ? cur.activeSeat : undefined;
    runtime.starting = true;
    void apiClient
      .concedeMatch(cur.matchId, seat)
      .then(({ result, faces }) => {
        runtime.starting = false;
        if (!runtime.isSessionCurrent(gen, authToken) || get().activeMatch?.matchId !== cur.matchId)
          return;
        if (get().lastResult?.matchId !== result.matchId)
          battle.applyRemoteBattleResult(result, faces);
        get().startMatch(pending);
      })
      .catch(() => {
        runtime.starting = false;
        const live = get().activeMatch;
        if (!runtime.isSessionCurrent(gen, authToken) || live?.matchId !== cur.matchId) return;
        set({
          toastMessage: "未能确认旧局已结束，请检查连接后重试。",
          ...(live.ended ? {} : { route: live.envelope.view.turn > 0 ? "battle" : "prematch" }),
        });
        void battle.refreshBoard(cur.matchId, seat).catch(() => undefined);
      });
  };
}

function createCancelReplaceMatch({ set }: StoreContext): DojoStoreState["cancelReplaceMatch"] {
  return () => set({ pendingMatchRequest: null });
}

function createSetActiveSeat({ set, get, battle }: StoreContext): DojoStoreState["setActiveSeat"] {
  return (seat) => {
    const current = get().activeMatch;
    if (
      !current ||
      current.mode !== "solo_mirror" ||
      current.ended ||
      current.isSpectator ||
      get().commandPending
    )
      return;
    void battle
      .refreshBoard(current.matchId, seat)
      .catch(() => set({ matchError: "切换座位失败，请重试。" }));
  };
}

function createDispatchBattleAction({
  set,
  get,
  runtime,
  battle,
}: StoreContext): DojoStoreState["dispatchBattleAction"] {
  return async (seat, action) => {
    const current = get().activeMatch;
    if (!current || current.isSpectator || get().pausedReason) return false;
    const actionToken = current.envelope.actionToken;
    if (!actionToken) {
      set({ matchError: "当前回合令牌不可用，请等待行动窗口" });
      return false;
    }
    const cmd: ClientCommandEnvelope = {
      matchId: current.matchId,
      commandId: runtime.nextClientCommandId(`act-${seat}`),
      actionToken,
      payload: { type: "action", action },
    };

    return battle.send(seat, cmd);
  };
}

function createDispatchBattleDecision({
  set,
  get,
  runtime,
  battle,
}: StoreContext): DojoStoreState["dispatchBattleDecision"] {
  return async (seat, decision) => {
    const current = get().activeMatch;
    const prompt = current?.envelope.prompt;
    if (!current || current.isSpectator || get().pausedReason || !prompt) {
      set({ matchError: "当前没有需要确认的选择" });
      return false;
    }
    const cmd: ClientCommandEnvelope = {
      matchId: current.matchId,
      commandId: runtime.nextClientCommandId(`dec-${seat}`),
      expectedPromptGeneration: prompt.generation,
      payload: { type: "decision", decision },
    };

    return battle.send(seat, cmd);
  };
}

function createConcedeMatch({
  set,
  get,
  runtime,
  battle,
}: StoreContext): DojoStoreState["concedeMatch"] {
  return () => {
    const current = get().activeMatch;
    if (!current || current.isSpectator || current.ended) return;
    const gen = runtime.sessionGeneration,
      tok = get().authToken;
    const seat = current.mode === "solo_mirror" ? current.activeSeat : undefined;
    void apiClient
      .concedeMatch(current.matchId, seat)
      .then(({ result, faces }) => {
        if (runtime.isSessionCurrent(gen, tok) && get().lastResult?.matchId !== result.matchId)
          battle.applyRemoteBattleResult(result, faces);
      })
      .catch(() => {
        if (runtime.isSessionCurrent(gen, tok))
          void battle
            .refreshBoard(current.matchId, seat)
            .catch(() => set({ matchError: "未能确认投降，请检查连接。" }));
      });
  };
}

function createClearActiveMatch({
  set,
  runtime,
}: StoreContext): DojoStoreState["clearActiveMatch"] {
  return () => {
    runtime.leaveSpectateChannelIfActive();
    remoteClient.setReconnectContext({ matchId: null, spectateRoomCode: null });
    set({
      activeMatch: null,
      onlineMatchId: null,
      spectatingMatchId: null,
      spectatingRoomCode: null,
      pausedReason: null,
      matchError: null,
      pendingMatchRequest: null,
    });
  };
}

export function createMatchSlice(ctx: StoreContext) {
  return {
    startMatch: createStartMatch(ctx),
    confirmReplaceMatch: createConfirmReplaceMatch(ctx),
    cancelReplaceMatch: createCancelReplaceMatch(ctx),
    setActiveSeat: createSetActiveSeat(ctx),
    dispatchBattleAction: createDispatchBattleAction(ctx),
    dispatchBattleDecision: createDispatchBattleDecision(ctx),
    concedeMatch: createConcedeMatch(ctx),
    clearActiveMatch: createClearActiveMatch(ctx),
  };
}
