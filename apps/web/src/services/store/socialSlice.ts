import { ensurePrintFaces } from "../catalog";
import { ApiError, apiClient } from "../apiClient";
import { remoteClient } from "../remoteClient";
import { checkDeckForPlay, deckPrintIds, formatLabel } from "../../utils/deckHelpers";
import { type DojoStoreState, type StoreContext } from "./types";
import { mapServerFriend, mapServerFriendRequest } from "./profileMappers";
import { mapServerHistoryItem } from "./matchMappers";

function createRefreshFriends({
  set,
  get,
  runtime,
}: StoreContext): DojoStoreState["refreshFriends"] {
  return async () => {
    const { serverOnline, authToken } = get();
    if (!serverOnline || !authToken) return;
    const gen = runtime.sessionGeneration;
    try {
      const { friends, requests } = await apiClient.listFriends();
      if (!runtime.isSessionCurrent(gen, authToken)) return;
      const myId = get().account.trainerId;
      set({
        friends: friends.map(mapServerFriend),
        friendRequests: requests.filter((r) => r.to === myId).map(mapServerFriendRequest),
      });
    } catch {
      // ignore
    }
  };
}

function createRefreshMatchHistory({
  set,
  get,
  runtime,
}: StoreContext): DojoStoreState["refreshMatchHistory"] {
  return async () => {
    const { serverOnline, authToken } = get();
    if (!serverOnline || !authToken) return;
    const gen = runtime.sessionGeneration;
    try {
      const { history } = await apiClient.listMatchHistory();
      if (!runtime.isSessionCurrent(gen, authToken)) return;
      const mapped = history.map(mapServerHistoryItem);
      set({ history: mapped });
    } catch {
      // ignore
    }
  };
}

function createFetchMatchReplay({ get }: StoreContext): DojoStoreState["fetchMatchReplay"] {
  return async (matchId) => {
    const { serverOnline, authToken } = get();
    if (!serverOnline || !authToken) return null;
    try {
      return await apiClient.getMatchReplay(matchId);
    } catch {
      return null;
    }
  };
}

function createAddFriendById({ set, get, runtime }: StoreContext): DojoStoreState["addFriendById"] {
  return (rawId) => {
    const normalized = rawId.trim().toUpperCase().startsWith("#OPD-")
      ? rawId.trim().toUpperCase()
      : `#OPD-${rawId
          .trim()
          .toUpperCase()
          .replace(/^#?OPD-?/, "")}`;
    if (!/^#OPD-[A-Z0-9]{4}$/.test(normalized)) {
      set({ toastMessage: "请输入有效训练家编号（如 #OPD-4A9K）" });
      return false;
    }

    const { serverOnline, authToken } = get();
    if (!serverOnline || !authToken) {
      set({ toastMessage: "请先连接对战服务器。" });
      return false;
    }
    if (normalized === get().account.trainerId) {
      set({ toastMessage: "不能添加自己为好友" });
      return false;
    }
    const gen = runtime.sessionGeneration;
    void apiClient
      .sendFriendRequest(normalized)
      .then(() => {
        if (!runtime.isSessionCurrent(gen, authToken)) return;
        set({ toastMessage: `已向 ${normalized} 发送好友申请` });
      })
      .catch((err: unknown) => {
        if (!runtime.isSessionCurrent(gen, authToken)) return;
        const msg =
          err instanceof ApiError && err.status === 409
            ? "该训练家已在你的好友列表中"
            : err instanceof ApiError && err.status === 404
              ? `未找到训练家编号 ${normalized}`
              : "发送好友申请失败";
        set({ toastMessage: msg });
      });
    return true;
  };
}

function createRespondFriendRequest({
  set,
  get,
  runtime,
}: StoreContext): DojoStoreState["respondFriendRequest"] {
  return (id, accept) => {
    const { serverOnline, authToken } = get();
    if (!serverOnline || !authToken) {
      set({ toastMessage: "请先连接对战服务器。" });
      return;
    }
    const gen = runtime.sessionGeneration;
    void apiClient
      .respondFriendRequest(id, accept)
      .then(({ friend }) => {
        if (!runtime.isSessionCurrent(gen, authToken)) return;
        set((state) => ({
          friendRequests: state.friendRequests.map((r) =>
            r.id === id ? { ...r, status: accept ? "accepted" : "declined" } : r,
          ),
          friends: friend
            ? [
                mapServerFriend(friend),
                ...state.friends.filter((f) => f.trainerId !== friend.trainerId),
              ]
            : state.friends,
          toastMessage: accept ? "已通过好友申请" : "已忽略好友申请",
        }));
      })
      .catch(() => {
        if (!runtime.isSessionCurrent(gen, authToken)) return;
        set({ toastMessage: "处理好友申请失败，请稍后重试" });
      });
  };
}

function createShareDeckWithFriend({
  get,
  runtime,
}: StoreContext): DojoStoreState["shareDeckWithFriend"] {
  return async (toTrainerId, deckId) => {
    const { serverOnline, authToken } = get();
    if (!serverOnline || !authToken) return false;
    try {
      await apiClient.shareDeck(toTrainerId, runtime.resolveRemoteDeckId(deckId));
      return true;
    } catch {
      return false;
    }
  };
}

function createChallengeFriend({
  set,
  get,
  runtime,
  battle,
}: StoreContext): DojoStoreState["challengeFriend"] {
  return async (friend, deckId, format) => {
    const { serverOnline, authToken, account } = get();
    if (!serverOnline || !authToken) {
      set({ toastMessage: "请先连接对战服务器。" });
      return false;
    }
    const deck = get().decks.find(
      (d) => d.id === deckId || d.id === runtime.resolveRemoteDeckId(deckId),
    );
    const requestedFormat = format;
    const loaded =
      deck &&
      deck.format === requestedFormat &&
      (await ensurePrintFaces(deck.format, deckPrintIds(deck.cards)).then(
        () => true,
        () => false,
      ));
    if (get().authToken !== authToken) return false;
    const latest = get().decks.find(
      (d) => d.id === deckId || d.id === runtime.resolveRemoteDeckId(deckId),
    );
    if (latest && latest.format === requestedFormat && !loaded) {
      const msg = "无法加载出战赛制目录，请重试。";
      set({ matchError: msg, toastMessage: msg });
      return false;
    }
    if (
      !latest ||
      !requestedFormat ||
      !loaded ||
      !checkDeckForPlay(latest, requestedFormat).legal
    ) {
      const msg = requestedFormat
        ? `请选择一套合法的${formatLabel(requestedFormat)}卡组`
        : "请选择合法卡组";
      set({ matchError: msg, toastMessage: msg });
      return false;
    }
    runtime.leaveSpectateChannelIfActive();
    battle.registerRemoteHandlersOnce();
    const connected = await remoteClient.ensureConnected(authToken);
    if (!connected) {
      set({ toastMessage: "实时连接未就绪，请稍后重试" });
      return false;
    }
    runtime.pendingChallengeTarget = {
      trainerId: friend.trainerId,
      nickname: friend.nickname,
      format,
    };
    set({ lobbyMode: "friend_room", route: "play", matchError: null });
    remoteClient.createRoom(
      runtime.resolveRemoteDeckId(deckId),
      format,
      account.settings.allowSpectate,
    );
    return true;
  };
}

function createDismissInvite({ set }: StoreContext): DojoStoreState["dismissInvite"] {
  return () => set({ incomingInvite: null });
}

export function createSocialSlice(ctx: StoreContext) {
  return {
    refreshFriends: createRefreshFriends(ctx),
    refreshMatchHistory: createRefreshMatchHistory(ctx),
    fetchMatchReplay: createFetchMatchReplay(ctx),
    addFriendById: createAddFriendById(ctx),
    respondFriendRequest: createRespondFriendRequest(ctx),
    shareDeckWithFriend: createShareDeckWithFriend(ctx),
    challengeFriend: createChallengeFriend(ctx),
    dismissInvite: createDismissInvite(ctx),
  };
}
