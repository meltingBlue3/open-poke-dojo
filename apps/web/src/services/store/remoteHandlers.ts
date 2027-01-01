import type { RemoteEventHandlers } from "../remoteClient";
import { remoteClient } from "../remoteClient";
import { formatLabel } from "../../utils/deckHelpers";
import { PAUSED_RULING_MESSAGE, type StoreContext } from "./types";
import { mapServerFriend, mapServerFriendRequest } from "./profileMappers";

export function battleHandlers({ set, get, runtime, battle }: StoreContext): RemoteEventHandlers {
  return {
    onConnect: () => {
      set({ serverOnline: true, realtimeStatus: "connected" });
      const active = get().activeMatch;
      if (active && get().lastResult?.matchId !== active.matchId) {
        if (active.ended || active.isSpectator) battle.recoverResult(active.matchId);
        else if (active.mode === "solo_mirror" && !get().commandPending)
          void battle.refreshBoard(active.matchId, active.activeSeat).catch(() => undefined);
      }
    },
    onDisconnect: () => {
      if (!get().authToken) return;
      const offline = typeof navigator !== "undefined" && navigator.onLine === false;
      set({ realtimeStatus: offline ? "offline" : "reconnecting" });
    },
    onBattleChanged: ({ matchId, seat }) => {
      const active = get().activeMatch;
      if (
        !get().commandPending &&
        active?.matchId === matchId &&
        active.activeSeat === seat &&
        !active.ended
      )
        void battle.refreshBoard(matchId, seat).catch(() => undefined);
    },
    onQueueMatched: ({ matchId }) => {
      runtime.expectedMatchIds.add(matchId);
      set({
        matchmakingActive: false,
        onlineMatchId: matchId,
        pausedReason: null,
        matchError: null,
      });
      remoteClient.setReconnectContext({ matchId, spectateRoomCode: null });
      remoteClient.joinBattle(matchId);
    },

    onRoomUpdate: (room) => {
      const state = get();
      if (room.matchId) {
        runtime.expectedMatchIds.add(room.matchId);
      }
      set({
        activeRoom: room,
        matchError: null,
        ...(room.matchId ? { onlineMatchId: room.matchId, pausedReason: null } : {}),
      });
      if (room.matchId) {
        remoteClient.setReconnectContext({
          matchId: room.matchId,
          spectateRoomCode: null,
        });
      }
      // Dispatch real duel:invite once the host room is created for a friend challenge
      if (
        runtime.pendingChallengeTarget &&
        room.host === state.account.trainerId &&
        !room.guest &&
        !room.matchId
      ) {
        const target = runtime.pendingChallengeTarget;
        runtime.pendingChallengeTarget = null;
        remoteClient.sendDuelInvite({
          id: `inv-${Date.now().toString(36)}`,
          from: state.account.trainerId,
          to: target.trainerId,
          status: "pending",
          roomCode: room.roomCode,
          format: room.format,
        });
        set({
          toastMessage: `已创建好友房 ${room.roomCode}，并向 ${target.nickname} 发送切磋邀请`,
        });
      }
    },

    onBattleView: (envelope, faces) => {
      if (envelope.mode === "solo_mirror") return;
      battle.applyRemoteBattleView(envelope, undefined, undefined, faces);
    },

    onBattleResult: (summary, faces) => {
      battle.receiveBattleResult(summary, faces);
    },

    onBattleError: (payload) => {
      const state = get();
      if (!payload.matchId) runtime.pendingChallengeTarget = null;
      if (state.matchmakingActive && !payload.matchId) {
        set({
          matchmakingActive: false,
          matchError: payload.message || "匹配请求被拒绝，请检查卡组或重试",
          toastMessage: payload.message || "匹配未能启动，请检查卡组后重试",
        });
        return;
      }
      if (payload.matchId) {
        const isCurrent =
          state.onlineMatchId === payload.matchId ||
          state.spectatingMatchId === payload.matchId ||
          state.activeMatch?.matchId === payload.matchId;
        if (!isCurrent) return;
      }
      if (payload.code === "unresolved_ruling") {
        set({ pausedReason: PAUSED_RULING_MESSAGE });
        return;
      }
      set({
        matchError: payload.message || "服务器拒绝了当前请求",
        toastMessage: payload.message || "操作未能完成，请重试",
      });
    },
  };
}
export function socialHandlers({ set, get }: StoreContext): RemoteEventHandlers {
  return {
    onFriendUpdate: (friend) => {
      const mapped = mapServerFriend(friend);
      set((state) => ({
        friends: [mapped, ...state.friends.filter((f) => f.trainerId !== mapped.trainerId)],
      }));
    },

    onFriendRequest: (req) => {
      const mapped = mapServerFriendRequest(req);
      set((state) => ({
        friendRequests: [mapped, ...state.friendRequests.filter((r) => r.id !== mapped.id)],
        toastMessage: `收到来自 ${mapped.fromTrainerId} 的好友申请`,
      }));
    },

    onDuelInvite: (invite) => {
      const existingFriend = get().friends.find((f) => f.trainerId === invite.from);
      set({
        incomingInvite: {
          id: invite.id,
          fromTrainerId: invite.from,
          fromNickname: existingFriend?.nickname ?? `训练家 ${invite.from.slice(-4)}`,
          avatar: existingFriend?.avatar ?? "psychic",
          deckName: formatLabel(invite.format),
          format: invite.format,
          roomCode: invite.roomCode,
          expiresInSec: 30,
        },
      });
    },

    onDeckShare: (share) => {
      set({
        toastMessage: `收到好友 ${share.from} 分享的卡组「${share.name}」`,
      });
    },
  };
}
