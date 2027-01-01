import { io, type Socket } from "socket.io-client";
import type { Format } from "@open-poke-dojo/cards";
import type {
  BattleAck,
  BattleViewEnvelope,
  ClientCommandEnvelope,
  ClientToServerEvents,
  MatchResultSummary,
  PublicCardFaces,
  ServerToClientEvents,
} from "@open-poke-dojo/protocol";
import {
  apiClient,
  type CommandResponse,
  getApiBaseUrl,
  type ServerDeckShare,
  type ServerFriend,
  type ServerFriendRequest,
  type ServerFriendRoom,
} from "./apiClient";

export interface QueueMatchedPayload {
  matchId: string;
  opponent: string;
  format: Format;
}

export interface DuelInvitePayload {
  id: string;
  from: string;
  to: string;
  status: "pending" | "accepted" | "declined";
  roomCode: string;
  format: Format;
}

export interface RemoteEventHandlers {
  onConnect?: () => void;
  onDisconnect?: () => void;
  onQueueMatched?: (payload: QueueMatchedPayload) => void;
  onRoomUpdate?: (room: ServerFriendRoom) => void;
  onBattleChanged?: (notice: { matchId: string; seat: "A" | "B" }) => void;
  onBattleView?: (envelope: BattleViewEnvelope, faces: PublicCardFaces) => void;
  onBattleAck?: (ack: BattleAck) => void;
  onBattleResult?: (result: MatchResultSummary, faces: PublicCardFaces) => void;
  onBattleError?: (payload: { code: string; message: string; matchId?: string }) => void;
  onFriendUpdate?: (friend: ServerFriend) => void;
  onFriendRequest?: (req: ServerFriendRequest) => void;
  onDuelInvite?: (invite: DuelInvitePayload) => void;
  onDeckShare?: (share: ServerDeckShare) => void;
}

class RemoteRealtimeClient {
  private socket: Socket<ServerToClientEvents, ClientToServerEvents> | null = null;
  private activeToken: string | null = null;
  private handlers: RemoteEventHandlers = {};
  private reconnectMatchId: string | null = null;
  private reconnectSpectateRoomCode: string | null = null;
  private serverDisconnectAttempts = 0;
  private serverDisconnectTimer: ReturnType<typeof setTimeout> | null = null;

  private clearServerDisconnectTimer(): void {
    if (this.serverDisconnectTimer !== null) {
      clearTimeout(this.serverDisconnectTimer);
      this.serverDisconnectTimer = null;
    }
  }

  public setHandlers(handlers: RemoteEventHandlers): void {
    this.handlers = handlers;
  }

  public setReconnectContext(ctx: {
    matchId: string | null;
    spectateRoomCode: string | null;
  }): void {
    this.reconnectMatchId = ctx.matchId;
    this.reconnectSpectateRoomCode = ctx.spectateRoomCode;
  }

  public isConnected(): boolean {
    return Boolean(this.socket?.connected);
  }

  public connect(token: string): void {
    if (this.socket && this.activeToken === token) {
      if (!this.socket.connected) {
        this.socket.connect();
      }
      return;
    }
    this.disconnect();
    this.activeToken = token;

    const baseUrl = getApiBaseUrl();
    const socket: Socket<ServerToClientEvents, ClientToServerEvents> = io(baseUrl || undefined, {
      auth: { token },
      transports: ["websocket", "polling"],
      reconnection: true,
      reconnectionAttempts: 10,
      reconnectionDelay: 500,
    });

    socket.on("connect", () => {
      this.serverDisconnectAttempts = 0;
      this.clearServerDisconnectTimer();
      this.handlers.onConnect?.();
      if (this.reconnectSpectateRoomCode) {
        socket.emit("spectate:join", { roomCode: this.reconnectSpectateRoomCode });
      } else if (this.reconnectMatchId) {
        socket.emit("battle:join", { matchId: this.reconnectMatchId });
      }
    });

    socket.on("disconnect", (reason) => {
      this.handlers.onDisconnect?.();
      if (
        reason === "io server disconnect" &&
        this.activeToken &&
        this.socket === socket &&
        this.serverDisconnectAttempts < 8
      ) {
        const delay = Math.min(5000, 600 * 2 ** this.serverDisconnectAttempts);
        this.serverDisconnectAttempts += 1;
        this.clearServerDisconnectTimer();
        this.serverDisconnectTimer = setTimeout(() => {
          this.serverDisconnectTimer = null;
          if (this.socket === socket && this.activeToken && !socket.connected) {
            socket.connect();
          }
        }, delay);
      }
    });

    socket.on("queue:matched", (payload) => {
      this.handlers.onQueueMatched?.(payload);
    });

    socket.on("room:update", (room) => {
      this.handlers.onRoomUpdate?.(room);
    });

    socket.on("battle:changed", (notice) => this.handlers.onBattleChanged?.(notice));
    socket.on("battle:view", (envelope, faces) => {
      this.handlers.onBattleView?.(envelope, faces);
    });

    socket.on("battle:ack", (ack) => {
      this.handlers.onBattleAck?.(ack);
    });

    socket.on("battle:result", (result, faces) => {
      this.handlers.onBattleResult?.(result, faces);
    });

    socket.on("battle:error", (payload) => {
      this.handlers.onBattleError?.(payload);
    });

    socket.on("friend:update", (friend) => {
      this.handlers.onFriendUpdate?.(friend);
    });

    socket.on("friend:request", (req) => {
      this.handlers.onFriendRequest?.(req);
    });

    socket.on("duel:invite", (invite) => {
      this.handlers.onDuelInvite?.(invite);
    });

    socket.on("deck:share", (share) => {
      this.handlers.onDeckShare?.(share);
    });

    this.socket = socket;
  }

  public async ensureConnected(token: string, timeoutMs = 4000): Promise<boolean> {
    this.connect(token);
    const sock = this.socket;
    if (!sock) return false;
    if (sock.connected) return true;

    return new Promise<boolean>((resolve) => {
      let settled = false;
      const done = (ok: boolean) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        sock.off("connect", onConnect);
        sock.off("connect_error", onErr);
        resolve(ok);
      };
      const onConnect = () => done(true);
      const onErr = () => done(false);
      const timer = setTimeout(() => done(sock.connected), timeoutMs);
      sock.on("connect", onConnect);
      sock.on("connect_error", onErr);
    });
  }

  public disconnect(): void {
    this.clearServerDisconnectTimer();
    this.serverDisconnectAttempts = 0;
    if (this.socket) {
      this.socket.removeAllListeners();
      this.socket.disconnect();
      this.socket = null;
    }
    this.activeToken = null;
    this.reconnectMatchId = null;
    this.reconnectSpectateRoomCode = null;
  }

  public joinQueue(deckId: string, format: Format): void {
    this.socket?.emit("queue:join", { deckId, format });
  }

  public leaveQueue(): void {
    this.socket?.emit("queue:leave", {});
  }

  public createRoom(deckId: string, format: Format, spectators: boolean): void {
    this.socket?.emit("room:create", { deckId, format, spectators });
  }

  public joinRoom(roomCode: string, deckId: string): void {
    this.socket?.emit("room:join", { roomCode, deckId });
  }

  public leaveRoom(roomCode: string): void {
    this.socket?.emit("room:leave", { roomCode });
  }

  public changeRoomDeck(roomCode: string, deckId: string): void {
    this.socket?.emit("room:deck", { roomCode, deckId });
  }
  public setRoomReady(roomCode: string, ready: boolean, deckId?: string): void {
    this.socket?.emit("room:ready", { roomCode, ready, deckId });
  }

  public spectateRoom(roomCode: string): void {
    this.socket?.emit("spectate:join", { roomCode });
  }

  public emitSpectateLeave(payload: { matchId?: string; roomCode?: string }): void {
    this.socket?.emit("spectate:leave", payload);
  }

  public joinBattle(matchId: string): void {
    this.socket?.emit("battle:join", { matchId });
  }

  public concedeBattle(matchId: string): void {
    this.socket?.emit("battle:concede", { matchId });
  }

  public sendDuelInvite(invite: DuelInvitePayload): void {
    this.socket?.emit("duel:invite", invite);
  }

  public async sendBattleCommand(
    command: ClientCommandEnvelope,
    signal: AbortSignal,
  ): Promise<{ ack: CommandResponse; viaHttp: boolean }> {
    const sock = this.socket;
    if (sock && sock.connected) {
      try {
        const ack = await new Promise<BattleAck>((resolve, reject) => {
          const timer = setTimeout(() => reject(new Error("socket ack timeout")), 4000);
          signal.addEventListener(
            "abort",
            () => {
              clearTimeout(timer);
              reject(signal.reason);
            },
            { once: true },
          );
          sock.emit("battle:command", command, (reply) => {
            clearTimeout(timer);
            resolve(reply);
          });
        });
        return { ack, viaHttp: false };
      } catch {
        // Fall through to HTTP command endpoint
      }
    }
    signal.throwIfAborted();
    const ack = await apiClient.submitMatchCommand(command.matchId, command, undefined, signal);
    return { ack, viaHttp: true };
  }
}

export const remoteClient = new RemoteRealtimeClient();
