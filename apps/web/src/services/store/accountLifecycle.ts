import {
  ApiError,
  type ServerMatchMeta,
  apiClient,
  probeServerHealth,
  setApiAuthToken,
} from "../apiClient";
import { remoteClient } from "../remoteClient";
import {
  DEFAULT_ACCOUNT,
  INITIAL_FRIENDS,
  INITIAL_REQUESTS,
  INITIAL_HISTORY,
  cloneInitialDecks,
  type DojoStoreState,
  type StoreContext,
} from "./types";
import { applyServerProfileToAccount } from "./profileMappers";
import { hydrateFromServerAuth } from "./session";

function activeMatchForSession(matches: ServerMatchMeta[], persistedId: string | null) {
  return (persistedId ? matches.find((m) => m.matchId === persistedId) : undefined) ?? matches[0];
}

function createInitializeSession(ctx: StoreContext): DojoStoreState["initializeSession"] {
  const { set, get, runtime, battle } = ctx;
  return async () => {
    const gen = runtime.sessionGeneration;
    const online = await probeServerHealth();
    if (gen !== runtime.sessionGeneration) return;
    set({ serverOnline: online });
    if (!online) {
      set({ sessionInitialized: true });
      return;
    }

    battle.registerRemoteHandlersOnce();
    const token = get().authToken;
    if (!token) {
      set({ sessionInitialized: true });
      return;
    }

    setApiAuthToken(token);
    try {
      const { profile } = await apiClient.getMe();
      if (gen !== runtime.sessionGeneration) return;
      const ok = await hydrateFromServerAuth(ctx, token, profile, gen);
      if (!ok || !runtime.isSessionCurrent(gen, token)) return;

      const { matches } = await apiClient.listActiveMatches();
      if (!runtime.isSessionCurrent(gen, token)) return;

      const activeMeta = activeMatchForSession(matches, get().onlineMatchId);

      if (activeMeta) {
        runtime.expectedMatchIds.add(activeMeta.matchId);
        runtime.matchMetaCache.set(activeMeta.matchId, activeMeta);
        const viewRes = await apiClient.getMatchView(activeMeta.matchId);
        if (!runtime.isSessionCurrent(gen, token)) return;

        const isPaused = viewRes.matchMeta.status === "paused_unresolved";
        battle.applyRemoteBattleView(
          viewRes.envelope,
          viewRes.matchMeta,
          isPaused ? "battle" : undefined,
          viewRes.faces,
        );

        if (viewRes.result) {
          battle.applyRemoteBattleResult(viewRes.result, viewRes.faces);
        } else if (activeMeta.mode !== "solo_mirror") {
          remoteClient.setReconnectContext({
            matchId: viewRes.matchMeta.matchId,
            spectateRoomCode: null,
          });
          await remoteClient.ensureConnected(token);
          if (runtime.isSessionCurrent(gen, token)) {
            remoteClient.joinBattle(viewRes.matchMeta.matchId);
          }
        }
      } else {
        set({ onlineMatchId: null });
      }
    } catch (err) {
      if (!runtime.isSessionCurrent(gen, token)) return;
      if (err instanceof ApiError && err.status === 401) {
        get().logout();
      }
    } finally {
      if (gen === runtime.sessionGeneration) {
        set({ sessionInitialized: true });
      }
    }
  };
}

function createLoginWithAccount(ctx: StoreContext): DojoStoreState["loginWithAccount"] {
  const { set, runtime } = ctx;
  return async (email, password) => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      return { ok: false, error: "请输入邮箱地址与登录密码" };
    }
    const online = await probeServerHealth(true);
    set({ serverOnline: online });
    if (!online) {
      return {
        ok: false,
        error: "无法连接对战服务器，请稍后重试",
      };
    }
    const gen = runtime.beginSession();
    try {
      const res = await apiClient.login(trimmedEmail, password);
      if (gen !== runtime.sessionGeneration) return { ok: false };
      await hydrateFromServerAuth(ctx, res.token, res.profile, gen);
      return { ok: true };
    } catch (err) {
      const msg =
        err instanceof ApiError && err.status === 401
          ? "邮箱或密码错误，请重新输入"
          : "登录失败，请检查邮箱与密码";
      return { ok: false, error: msg };
    }
  };
}

function createRegisterAccount(ctx: StoreContext): DojoStoreState["registerAccount"] {
  const { set, runtime } = ctx;
  return async (email, password) => {
    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      return { ok: false, error: "请输入有效邮箱地址" };
    }
    if (password.length < 8) {
      return { ok: false, error: "注册密码至少需要 8 位字符" };
    }
    const online = await probeServerHealth(true);
    set({ serverOnline: online });
    if (!online) {
      return {
        ok: false,
        error: "无法连接对战服务器，请稍后重试",
      };
    }
    const gen = runtime.beginSession();
    try {
      const res = await apiClient.register(trimmedEmail, password);
      if (gen !== runtime.sessionGeneration) return { ok: false };
      await hydrateFromServerAuth(ctx, res.token, res.profile, gen, "onboard");
      return { ok: true };
    } catch (err) {
      const msg =
        err instanceof ApiError && err.status === 409
          ? "该邮箱已被注册，请切换登录"
          : "注册失败，请检查邮箱格式与密码（至少 8 位）";
      return { ok: false, error: msg };
    }
  };
}

function createLoginAsGuest(ctx: StoreContext): DojoStoreState["loginAsGuest"] {
  const { set, runtime } = ctx;
  return async () => {
    const online = await probeServerHealth(true);
    set({ serverOnline: online });
    const gen = runtime.beginSession();
    if (online) {
      try {
        const res = await apiClient.loginGuest();
        if (gen !== runtime.sessionGeneration) return { ok: false };
        await hydrateFromServerAuth(ctx, res.token, res.profile, gen, "onboard");
        return { ok: true };
      } catch {
        if (gen !== runtime.sessionGeneration) return { ok: false };
      }
    }
    set({ toastMessage: "无法连接道馆，请检查服务连接。" });
    return { ok: false };
  };
}

function createCompleteOnboarding({
  set,
  get,
  runtime,
}: StoreContext): DojoStoreState["completeOnboarding"] {
  return async (nickname, avatar) => {
    const cleanNick = nickname.trim().slice(0, 24) || "道馆训练家";
    const { serverOnline, authToken } = get();
    if (serverOnline && authToken) {
      const gen = runtime.sessionGeneration;
      try {
        const updated = await apiClient.onboardingStep1({ nickname: cleanNick, avatar });
        if (!runtime.isSessionCurrent(gen, authToken)) return;
        set((state) => ({
          route: "home",
          account: applyServerProfileToAccount(updated, state.account, state.decks),
        }));
        return;
      } catch {
        if (!runtime.isSessionCurrent(gen, authToken)) return;
      }
    }

    set({ toastMessage: "未能保存训练家信息，请重试。" });
  };
}

function createLogout({ set, runtime }: StoreContext): DojoStoreState["logout"] {
  return () => {
    runtime.sessionGeneration += 1;
    runtime.leaveSpectateChannelIfActive();
    remoteClient.disconnect();
    setApiAuthToken(null);
    runtime.resetSessionRuntime();
    const freshDecks = cloneInitialDecks();
    set({
      route: "login",
      builderOrigin: null,
      guardBuilderExit: null,
      authToken: null,
      onlineMatchId: null,
      activeRoom: null,
      matchmakingActive: false,
      spectatingMatchId: null,
      spectatingRoomCode: null,
      pausedReason: null,
      activeMatch: null,
      pendingMatchRequest: null,
      incomingInvite: null,
      lastResult: null,
      lastResultFaces: {},
      lastResultRole: "A",
      lastResultMeta: null,
      lastMatchLogs: [],
      matchError: null,
      account: { ...DEFAULT_ACCOUNT },
      decks: freshDecks,
      deckRevision: 1,
      editingDeckId: freshDecks[0]?.id ?? "",
      unsavedDeckDraft: null,
      deckSyncStatus: "idle",
      deckSyncError: null,
      friends: INITIAL_FRIENDS,
      friendRequests: INITIAL_REQUESTS,
      history: INITIAL_HISTORY,
    });
  };
}

export function createAccountLifecycle(ctx: StoreContext) {
  return {
    initializeSession: createInitializeSession(ctx),
    loginWithAccount: createLoginWithAccount(ctx),
    registerAccount: createRegisterAccount(ctx),
    loginAsGuest: createLoginAsGuest(ctx),
    completeOnboarding: createCompleteOnboarding(ctx),
    logout: createLogout(ctx),
  };
}
