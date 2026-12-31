import { normalizeRoomCode } from "../../utils/roomCode";
import type { Format } from "@open-poke-dojo/cards/client";
import { ensurePrintFaces } from "../catalog";
import { remoteClient } from "../remoteClient";
import { checkDeckForPlay, deckPrintIds, formatLabel } from "../../utils/deckHelpers";
import { type StoreGet, type UserDeck, type DojoStoreState, type StoreContext } from "./types";

function createJoinMatchmaking({
  set,
  get,
  runtime,
  battle,
}: StoreContext): DojoStoreState["joinMatchmaking"] {
  return async (deckId, format) => {
    const { serverOnline, authToken } = get();
    if (!serverOnline || !authToken) return false;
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
      set({ matchError: "实时连接未就绪，请稍后重试" });
      return false;
    }
    set({ matchmakingActive: true, matchError: null });
    remoteClient.joinQueue(runtime.resolveRemoteDeckId(deckId), format);
    return true;
  };
}

function createLeaveMatchmaking({ set }: StoreContext): DojoStoreState["leaveMatchmaking"] {
  return () => {
    remoteClient.leaveQueue();
    set({ matchmakingActive: false });
  };
}

function createCreateFriendRoom({
  set,
  get,
  runtime,
  battle,
}: StoreContext): DojoStoreState["createFriendRoom"] {
  return async (deckId, format, spectators) => {
    const { serverOnline, authToken } = get();
    if (!serverOnline || !authToken) return false;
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
      set({ matchError: "实时连接未就绪，请稍后重试" });
      return false;
    }
    set({ matchError: null });
    remoteClient.createRoom(runtime.resolveRemoteDeckId(deckId), format, spectators);
    return true;
  };
}

function roomFormat(
  get: StoreGet,
  normalized: string,
  format: Format | undefined,
  deck: UserDeck | undefined,
) {
  const requestedFormat =
    format ??
    (get().incomingInvite?.roomCode === normalized ? get().incomingInvite?.format : undefined) ??
    deck?.format;

  return requestedFormat;
}
function createJoinFriendRoom({
  set,
  get,
  runtime,
  battle,
}: StoreContext): DojoStoreState["joinFriendRoom"] {
  return async (roomCode, deckId, format) => {
    const normalized = normalizeRoomCode(roomCode);
    if (!/^\d{3}-\d{3}$/.test(normalized)) {
      set({ matchError: "请输入有效的 6 位房号（格式如 482-915）" });
      return false;
    }
    const { serverOnline, authToken } = get();
    if (!serverOnline || !authToken) return false;
    const deck = get().decks.find(
      (d) => d.id === deckId || d.id === runtime.resolveRemoteDeckId(deckId),
    );
    const requestedFormat = roomFormat(get, normalized, format, deck);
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
      set({ matchError: "实时连接未就绪，请稍后重试" });
      return false;
    }
    set({ matchError: null, incomingInvite: null });
    remoteClient.joinRoom(normalized, runtime.resolveRemoteDeckId(deckId));
    return true;
  };
}

function createLeaveFriendRoom({ set, runtime }: StoreContext): DojoStoreState["leaveFriendRoom"] {
  return (roomCode) => {
    runtime.pendingChallengeTarget = null;
    remoteClient.leaveRoom(roomCode);
    set({ activeRoom: null });
  };
}

function createSetFriendRoomReady({ runtime }: StoreContext): DojoStoreState["setFriendRoomReady"] {
  return (roomCode, ready, deckId) => {
    remoteClient.setRoomReady(
      roomCode,
      ready,
      deckId ? runtime.resolveRemoteDeckId(deckId) : undefined,
    );
  };
}

function createSpectateFriendRoom({
  set,
  get,
  runtime,
  battle,
}: StoreContext): DojoStoreState["spectateFriendRoom"] {
  return async (roomCode) => {
    const normalized = normalizeRoomCode(roomCode);
    if (!/^\d{3}-\d{3}$/.test(normalized)) {
      set({ matchError: "请输入有效的 6 位房号（格式如 482-915）" });
      return false;
    }
    const { serverOnline, authToken } = get();
    if (!serverOnline || !authToken) {
      set({ matchError: "请先连接对战服务器。" });
      return false;
    }
    runtime.leaveSpectateChannelIfActive();
    battle.registerRemoteHandlersOnce();
    const connected = await remoteClient.ensureConnected(authToken);
    if (!connected) {
      set({ matchError: "实时连接未就绪，请稍后重试" });
      return false;
    }
    set({
      matchError: null,
      spectatingMatchId: null,
      spectatingRoomCode: normalized,
      pausedReason: null,
    });
    remoteClient.setReconnectContext({
      matchId: null,
      spectateRoomCode: normalized,
    });
    remoteClient.spectateRoom(normalized);
    return true;
  };
}

function createExitSpectate({ set, runtime }: StoreContext): DojoStoreState["exitSpectate"] {
  return () => {
    runtime.leaveSpectateChannelIfActive();
    remoteClient.setReconnectContext({ matchId: null, spectateRoomCode: null });
    set({
      activeMatch: null,
      spectatingMatchId: null,
      spectatingRoomCode: null,
      pausedReason: null,
      matchError: null,
      route: "play",
    });
  };
}

export function createOnlineSlice(ctx: StoreContext) {
  return {
    joinMatchmaking: createJoinMatchmaking(ctx),
    leaveMatchmaking: createLeaveMatchmaking(ctx),
    createFriendRoom: createCreateFriendRoom(ctx),
    joinFriendRoom: createJoinFriendRoom(ctx),
    leaveFriendRoom: createLeaveFriendRoom(ctx),
    changeFriendRoomDeck: (roomCode: string, deckId: string) => {
      ctx.set({ matchError: null });
      remoteClient.changeRoomDeck(roomCode, ctx.runtime.resolveRemoteDeckId(deckId));
    },
    setFriendRoomReady: createSetFriendRoomReady(ctx),
    spectateFriendRoom: createSpectateFriendRoom(ctx),
    exitSpectate: createExitSpectate(ctx),
  };
}
