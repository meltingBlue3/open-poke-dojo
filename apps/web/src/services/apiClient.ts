import type { DeckCardEntry, Format } from "@open-poke-dojo/cards";
import type { SeatId } from "@open-poke-dojo/engine";
import type {
  PublicCatalog,
  PublicCatalogLookup,
  PublicCardFaces,
  MirrorRequest,
  BattleAck,
  BattleViewEnvelope,
  ClientCommandEnvelope,
  DeckRecord,
  MatchMode,
  MatchResultSummary,
  ReplayTurnSummary,
  TrainerProfile,
} from "@open-poke-dojo/protocol";
import type { Difficulty } from "@open-poke-dojo/simulator";
import type { AvatarAttribute } from "@open-poke-dojo/ui";

export interface ServerFriend {
  trainerId: string;
  nickname: string;
  avatar: AvatarAttribute;
  online: boolean;
}

export interface ServerFriendRequest {
  id: string;
  from: string;
  to: string;
  status: "pending" | "accepted" | "declined";
}

export interface ServerDeckShare {
  from: string;
  to: string;
  code: string;
  name: string;
  format: Format;
}

export interface ServerFriendRoom {
  ownDeckId?: string | undefined;
  roomCode: string;
  format: Format;
  host: string;
  guest: string | null;
  ready: string[];
  spectators?: boolean | undefined;
  matchId?: string | null | undefined;
}

export interface ServerMatchMeta {
  contentVersion: string;
  matchId: string;
  mode: MatchMode;
  format: Format;
  roomCode: string | null;
  status: string;
  allowSpectators: boolean;
  seat: SeatId | null;
  seatATrainerId: string;
  seatBTrainerId: string;
  seatADeckName?: string;
  seatBDeckName?: string;
  seatAName: string;
  seatBName: string;
  createdAt: string;
  endedAt: string | null;
}

export interface ServerMatchViewResponse {
  faces: PublicCardFaces;
  matchMeta: ServerMatchMeta;
  envelope: BattleViewEnvelope;
  result?: MatchResultSummary;
}

export type CommandResponse = BattleAck & {
  finalView?: ServerMatchViewResponse & { result: MatchResultSummary };
};

export interface ServerHistoryItem extends ServerMatchMeta {
  faces: PublicCardFaces;
  result: MatchResultSummary;
  reason: string;
}

export interface ServerReplayResponse {
  faces: PublicCardFaces;
  matchMeta: ServerMatchMeta & { reason: string };
  result: MatchResultSummary;
  timeline: ReplayTurnSummary[];
  events: BattleViewEnvelope["recentEvents"];
}

export interface AuthResponsePayload {
  token: string;
  profile: TrainerProfile | null;
}

export interface ValidateDeckResult {
  legal: boolean;
  totalCards: number;
  missingCards: string[];
  copyViolations: string[];
  formatViolations: string[];
  radiantViolations: string[];
  aceSpecViolations: string[];
  prismStarViolations: string[];
  noOrdinaryBasic: boolean;
}

export class ApiError extends Error {
  public readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
  }
}

export function getApiBaseUrl(): string {
  const raw = import.meta.env.VITE_API_BASE_URL;
  if (typeof raw === "string" && raw.trim().length > 0) {
    return raw.trim().replace(/\/+$/, "");
  }
  return typeof window === "undefined" ? "http://127.0.0.1:3001" : "";
}

let currentToken: string | null = null;
let inFlightHealthPromise: Promise<boolean> | null = null;
let lastHealthValue: boolean | null = null;

export function setApiAuthToken(token: string | null): void {
  currentToken = token;
}

export function getApiAuthToken(): string | null {
  return currentToken;
}

export function getLastKnownServerHealth(): boolean | null {
  return lastHealthValue;
}

export function probeServerHealth(force = false): Promise<boolean> {
  if (!force && lastHealthValue === true) {
    return Promise.resolve(true);
  }
  if (!force && inFlightHealthPromise) {
    return inFlightHealthPromise;
  }
  const run: Promise<boolean> = (async () => {
    if (typeof fetch !== "function") {
      lastHealthValue = false;
      return false;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 1500);
    try {
      const res = await fetch(`${getApiBaseUrl()}/api/health`, {
        method: "GET",
        signal: controller.signal,
      });
      if (!res.ok) {
        lastHealthValue = false;
        return false;
      }
      const data = (await res.json()) as { ok?: unknown };
      const ok = data.ok === true;
      lastHealthValue = ok;
      return ok;
    } catch {
      lastHealthValue = false;
      return false;
    } finally {
      clearTimeout(timer);
    }
  })();
  inFlightHealthPromise = run;
  void run.finally(() => {
    if (inFlightHealthPromise === run) {
      inFlightHealthPromise = null;
    }
  });
  return run;
}

async function request<T>(
  path: string,
  options: {
    method?: "GET" | "POST" | "PATCH" | "DELETE";
    body?: unknown;
    auth?: boolean;
    extraHeaders?: Record<string, string>;
    signal?: AbortSignal;
  } = {},
): Promise<T> {
  const method = options.method ?? "GET";
  const headers: Record<string, string> = { ...(options.extraHeaders ?? {}) };
  if (options.body !== undefined) {
    headers["Content-Type"] = "application/json";
  }
  if (options.auth !== false && currentToken) {
    headers.Authorization = `Bearer ${currentToken}`;
  }
  const init: RequestInit = { method, headers };
  if (options.signal) init.signal = options.signal;
  if (options.body !== undefined) {
    init.body = JSON.stringify(options.body);
  }
  const res = await fetch(`${getApiBaseUrl()}${path}`, init);
  if (!res.ok) {
    let msg = `HTTP ${res.status}`;
    try {
      const errBody = (await res.json()) as { error?: string };
      if (typeof errBody.error === "string" && errBody.error) {
        msg = errBody.error;
      }
    } catch {
      // ignore non-json error body
    }
    throw new ApiError(res.status, msg);
  }
  return (await res.json()) as T;
}

export const apiClient = {
  catalog: () => request<PublicCatalog>("/api/catalog", { auth: false }),
  lookupPrints: (format: Format, ids: string[]) =>
    request<PublicCatalogLookup>(
      `/api/catalog/formats/${encodeURIComponent(format)}/lookup?ids=${ids.join(",")}`,
      {
        auth: false,
      },
    ),
  // Auth & Profile
  register: (email: string, password: string) =>
    request<AuthResponsePayload>("/api/auth/register", {
      method: "POST",
      body: { email, password },
      auth: false,
    }),
  login: (email: string, password: string) =>
    request<AuthResponsePayload>("/api/auth/login", {
      method: "POST",
      body: { email, password },
      auth: false,
    }),
  logout: (tokenOverride?: string) =>
    request<{ ok: true }>("/api/auth/logout", {
      method: "POST",
      auth: !tokenOverride,
      ...(tokenOverride ? { extraHeaders: { Authorization: `Bearer ${tokenOverride}` } } : {}),
    }),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: true }>("/api/auth/password", {
      method: "POST",
      body: { currentPassword, newPassword },
    }),
  deleteAccount: (password: string) =>
    request<{ deleted: true }>("/api/auth/account", { method: "DELETE", body: { password } }),
  getMe: () => request<{ profile: TrainerProfile }>("/api/auth/me"),
  onboardingStep1: (body: { nickname: string; avatar: AvatarAttribute }) =>
    request<TrainerProfile>("/api/onboarding/step1", { method: "POST", body }),
  patchProfile: (patch: Partial<Omit<TrainerProfile, "trainerId" | "guest">>) =>
    request<TrainerProfile>("/api/profile", { method: "PATCH", body: patch }),
  listDecks: () => request<DeckRecord[]>("/api/decks"),
  createDeck: (body: { name: string; format: Format; cards: DeckCardEntry[] }) =>
    request<DeckRecord>("/api/decks", { method: "POST", body }),
  updateDeck: (
    id: string,
    patch: Partial<{ name: string; format: Format; cards: DeckCardEntry[] }> & {
      expectedRevision: number;
    },
  ) =>
    request<DeckRecord>(`/api/decks/${encodeURIComponent(id)}`, { method: "PATCH", body: patch }),
  deleteDeck: (id: string) =>
    request<{ deleted: boolean }>(`/api/decks/${encodeURIComponent(id)}`, { method: "DELETE" }),
  validateDeck: (body: { format: Format; cards: DeckCardEntry[] }) =>
    request<ValidateDeckResult>("/api/decks/validate", { method: "POST", body }),

  importDeck(
    body: {
      code: string;
      format: Format;
      catalogNamespace: PublicCatalog["catalogNamespace"];
      contentVersion: string;
      formatRevision?: string;
    },
    signal: AbortSignal,
  ) {
    return request<{
      format: Format;
      cards: DeckCardEntry[];
      substitutions: string[];
      catalogNamespace: PublicCatalog["catalogNamespace"];
      contentVersion: string;
      formatRevision: string;
    }>("/api/decks/import", { method: "POST", body, signal });
  },

  // Friends
  listFriends(): Promise<{ friends: ServerFriend[]; requests: ServerFriendRequest[] }> {
    return request<{ friends: ServerFriend[]; requests: ServerFriendRequest[] }>("/api/friends");
  },

  searchFriend(trainerId: string): Promise<ServerFriend> {
    return request<ServerFriend>(`/api/friends/search?trainerId=${encodeURIComponent(trainerId)}`);
  },

  sendFriendRequest(toTrainerId: string): Promise<ServerFriendRequest> {
    return request<ServerFriendRequest>("/api/friends/request", {
      method: "POST",
      body: { toTrainerId },
    });
  },

  respondFriendRequest(
    id: string,
    accept: boolean,
  ): Promise<{ request: ServerFriendRequest; friend?: ServerFriend }> {
    return request<{ request: ServerFriendRequest; friend?: ServerFriend }>(
      `/api/friends/requests/${encodeURIComponent(id)}/respond`,
      {
        method: "POST",
        body: { accept },
      },
    );
  },

  shareDeck(toTrainerId: string, deckId: string): Promise<ServerDeckShare> {
    return request<ServerDeckShare>("/api/friends/share-deck", {
      method: "POST",
      body: { toTrainerId, deckId },
    });
  },

  // Matches & Replays
  startMirror: (body: MirrorRequest) =>
    request<ServerMatchViewResponse & { matchId: string }>("/api/matches/mirror", {
      method: "POST",
      body,
    }),
  startAiMatch(body: {
    deckId: string;
    format: Format;
    opponentDeckId?: string;
    aiDifficulty?: Difficulty;
    requestId?: string;
  }): Promise<{ matchId: string } & ServerMatchViewResponse> {
    const extraHeaders = body.requestId ? { "Idempotency-Key": body.requestId } : undefined;
    return request<{ matchId: string } & ServerMatchViewResponse>("/api/matches/ai", {
      method: "POST",
      body,
      ...(extraHeaders ? { extraHeaders } : {}),
    });
  },

  listActiveMatches(): Promise<{ matches: ServerMatchMeta[] }> {
    return request<{ matches: ServerMatchMeta[] }>("/api/matches/active");
  },

  listMatchHistory(): Promise<{ history: ServerHistoryItem[] }> {
    return request<{ history: ServerHistoryItem[] }>("/api/matches/history");
  },

  getMatchView(
    matchId: string,
    seat?: SeatId,
    signal?: AbortSignal,
  ): Promise<ServerMatchViewResponse> {
    return request<ServerMatchViewResponse>(
      `/api/matches/${encodeURIComponent(matchId)}/view${seat ? "?as=" + seat : ""}`,
      signal ? { signal } : {},
    );
  },

  submitMatchCommand(
    matchId: string,
    command: ClientCommandEnvelope,
    seat?: SeatId,
    signal?: AbortSignal,
  ): Promise<CommandResponse> {
    return request<CommandResponse>(
      `/api/matches/${encodeURIComponent(matchId)}/commands${seat ? "?as=" + seat : ""}`,
      {
        method: "POST",
        body: command,
        ...(signal ? { signal } : {}),
      },
    );
  },

  concedeMatch(
    matchId: string,
    seat?: SeatId,
  ): Promise<{ result: MatchResultSummary; faces: PublicCardFaces }> {
    return request<{ result: MatchResultSummary; faces: PublicCardFaces }>(
      `/api/matches/${encodeURIComponent(matchId)}/concede${seat ? "?as=" + seat : ""}`,
      {
        method: "POST",
      },
    );
  },

  getMatchReplay(matchId: string): Promise<ServerReplayResponse> {
    return request<ServerReplayResponse>(`/api/matches/${encodeURIComponent(matchId)}/replay`);
  },

  getRoom(roomCode: string): Promise<ServerFriendRoom> {
    return request<ServerFriendRoom>(`/api/rooms/${encodeURIComponent(roomCode)}`);
  },
};
