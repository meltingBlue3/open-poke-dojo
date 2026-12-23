import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Action, Decision, SeatId } from "@open-poke-dojo/engine";
import { validDraft, type DeckCardEntry, type Format } from "@open-poke-dojo/cards/client";
import { cardsForFormat, catalog, catalogScope, ensurePrintFaces } from "./catalog";
import type {
  BattleViewEnvelope,
  ClientCommandEnvelope,
  DeckRecord,
  MatchMode,
  MatchResultSummary,
  PublicCardFaces,
  ReplayTurnSummary,
  TrainerProfile,
} from "@open-poke-dojo/protocol";
import type { Difficulty } from "@open-poke-dojo/simulator";
import {
  AVATAR_OPTIONS,
  CARD_BACK_OPTIONS,
  COIN_OPTIONS,
  PLAYMAT_OPTIONS,
  type AvatarAttribute,
  type CardPresentation,
  type CardZoomCollection,
  type CardBackId,
  type CoinId,
  type PlaymatId,
} from "@open-poke-dojo/ui";
import {
  ApiError,
  apiClient,
  probeServerHealth,
  setApiAuthToken,
  type ServerFriend,
  type ServerFriendRequest,
  type ServerFriendRoom,
  type ServerHistoryItem,
  type ServerMatchMeta,
  type ServerReplayResponse,
} from "./apiClient";
import { remoteClient } from "./remoteClient";
import {
  formatProjectedEvent,
  formatProjectedEventSegments,
  type BattleLogEntry,
  type ClientMatchResultSummary,
  type MatchSnapshot,
} from "./matchView";
import { checkDeckForPlay, deckPrintIds, formatLabel } from "../utils/deckHelpers";

export type AppRoute =
  | "login"
  | "onboard"
  | "home"
  | "play"
  | "prematch"
  | "battle"
  | "result"
  | "decks"
  | "builder"
  | "gallery"
  | "friends"
  | "profile";

export type ResultViewerRole = "A" | "B" | "spectator";

export interface UserDeck {
  revision: number;
  id: string;
  name: string;
  format: Format;
  accentHex: string;
  cards: DeckCardEntry[];
  updatedAt: string;
}

export interface TrainerSettings {
  animationSpeed: "standard" | "fast";
  dragSensitivity: number;
  autoSkip: boolean;
  hoverPreview: boolean;
  sfxEnabled: boolean;
  bgmEnabled: boolean;
  volume: number;
  allowInvites: boolean;
  allowSpectate: boolean;
}

export interface TrainerCosmetics {
  cardBackId: CardBackId;
  playmatId: PlaymatId;
  coinId: CoinId;
}

export interface TrainerAccount {
  loggedIn: boolean;
  onboarded: boolean;
  guest: boolean;
  trainerId: string;
  nickname: string;
  avatar: AvatarAttribute;
  defaultDeckId: string;
  cosmetics: TrainerCosmetics;
  settings: TrainerSettings;
}

export interface FriendItem {
  trainerId: string;
  nickname: string;
  avatar: AvatarAttribute;
  status: "online" | "in_match" | "offline";
  favoriteDeckName: string;
  favoriteCardPrints: number[];
}

export interface FriendRequestItem {
  id: string;
  fromTrainerId: string;
  fromNickname: string;
  avatar: AvatarAttribute;
  note: string;
  status: "pending" | "accepted" | "declined";
}

export interface IncomingDuelInvite {
  id: string;
  fromTrainerId: string;
  fromNickname: string;
  avatar: AvatarAttribute;
  deckName: string;
  format: Format;
  roomCode: string;
  expiresInSec: number;
}

export interface MatchHistoryRecord {
  faces: PublicCardFaces;
  id: string;
  dateLabel: string;
  mode: MatchMode;
  format: Format;
  myDeckName: string;
  opponentName: string;
  opponentDeckName: string;
  result: "win" | "loss" | "draw";
  winnerSeat?: "A" | "B" | "draw";
  /** Aligned to viewer perspective: A = viewer, B = opponent (or Seat A : Seat B for solo_mirror) */
  prizeScore: { A: number; B: number };
  stats: {
    totalDamage: number;
    knockouts: number;
    supportersPlayed: number;
    evolutions: number;
  };
  keyCardPrintIds: number[];
  turnHighlights: { turn: number; actor: string; summary: string }[];
}

export interface LastResultMeta {
  matchId: string;
  mode: MatchMode;
  seatAName: string;
  seatBName: string;
  deckAName: string;
  deckBName: string;
}

export interface StartMatchParams {
  mode: "solo_mirror" | "ai_practice";
  format: Format;
  deckAId: string;
  deckBId: string;
  aiDifficulty?: Difficulty;
}

export const DEFAULT_SETTINGS: TrainerSettings = {
  animationSpeed: "standard",
  dragSensitivity: 1,
  autoSkip: false,
  hoverPreview: true,
  sfxEnabled: true,
  bgmEnabled: false,
  volume: 70,
  allowInvites: true,
  allowSpectate: true,
};

export const DEFAULT_COSMETICS: TrainerCosmetics = {
  cardBackId: "classic-blue",
  playmatId: "sunny-meadow",
  coinId: "poke-gold",
};

export const DEFAULT_ACCOUNT: TrainerAccount = {
  loggedIn: false,
  onboarded: false,
  guest: false,
  trainerId: "#OPD-3K8N",
  nickname: "道馆训练家",
  avatar: "fire",
  defaultDeckId: "",
  cosmetics: DEFAULT_COSMETICS,
  settings: DEFAULT_SETTINGS,
};

export const INITIAL_DECKS: UserDeck[] = [];

const INITIAL_FRIENDS: FriendItem[] = [];
const INITIAL_REQUESTS: FriendRequestItem[] = [];
const INITIAL_HISTORY: MatchHistoryRecord[] = [];
function cloneInitialDecks(): UserDeck[] {
  return [];
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

const VALID_AVATARS = new Set<string>(AVATAR_OPTIONS.map((a) => a.id));
const VALID_CARD_BACKS = new Set<string>(CARD_BACK_OPTIONS.map((c) => c.id));
const VALID_PLAYMATS = new Set<string>(PLAYMAT_OPTIONS.map((p) => p.id));
const VALID_COINS = new Set<string>(COIN_OPTIONS.map((c) => c.id));

const PAUSED_RULING_MESSAGE = "触发待裁定规则，对局已安全暂停在最后一次已提交状态（不会判负）。";

export function normalizeServerDeckId(id: string): string {
  return id;
}

export function normalizeCosmeticsFromServer(raw: TrainerProfile["cosmetics"]): TrainerCosmetics {
  return {
    cardBackId: VALID_CARD_BACKS.has(raw.cardBackId)
      ? (raw.cardBackId as CardBackId)
      : DEFAULT_COSMETICS.cardBackId,
    playmatId: VALID_PLAYMATS.has(raw.playmatId)
      ? (raw.playmatId as PlaymatId)
      : DEFAULT_COSMETICS.playmatId,
    coinId: VALID_COINS.has(raw.coinId) ? (raw.coinId as CoinId) : DEFAULT_COSMETICS.coinId,
  };
}

export function normalizeSettingsFromServer(
  raw: TrainerProfile["settings"],
  prev: TrainerSettings,
): TrainerSettings {
  return {
    ...prev,
    animationSpeed: raw.animationSpeed > 1.2 ? "fast" : "standard",
    dragSensitivity: Math.max(0.5, Math.min(2, raw.dragSensitivity)),
    autoSkip: raw.autoSkip,
    hoverPreview: raw.hoverPreview,
    volume: Math.round(Math.max(0, Math.min(1, raw.volume)) * 100),
    allowInvites: raw.allowInvites,
  };
}

export function toServerSettings(settings: TrainerSettings): TrainerProfile["settings"] {
  return {
    animationSpeed: settings.animationSpeed === "fast" ? 2 : 1,
    dragSensitivity: Math.max(0.5, Math.min(2, settings.dragSensitivity)),
    autoSkip: settings.autoSkip,
    hoverPreview: settings.hoverPreview,
    volume: Math.max(0, Math.min(1, settings.volume / 100)),
    allowInvites: settings.allowInvites,
  };
}

function mapServerDeck(record: DeckRecord): UserDeck {
  const normId = normalizeServerDeckId(record.id);
  return {
    id: normId,
    revision: record.revision,
    name: record.name,
    format: record.format,
    accentHex: computeDeckAccent(record.cards, record.format),
    cards: record.cards.map((c) => ({ ...c })),
    updatedAt: "已同步",
  };
}

function mapServerFriend(f: ServerFriend): FriendItem {
  return {
    trainerId: f.trainerId,
    nickname: f.nickname,
    avatar: VALID_AVATARS.has(f.avatar) ? f.avatar : "grass",
    status: f.online ? "online" : "offline",
    favoriteDeckName: "标准构筑卡组",
    favoriteCardPrints: [],
  };
}

function mapServerFriendRequest(r: ServerFriendRequest): FriendRequestItem {
  return {
    id: r.id,
    fromTrainerId: r.from,
    fromNickname: `训练家 ${r.from.slice(-4)}`,
    avatar: "water",
    note: "请求添加你为道馆好友",
    status: r.status,
  };
}

function formatDateLabel(iso: string | null): string {
  if (!iso) return "刚刚";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "刚刚";
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${d.getMonth() + 1}/${d.getDate()} ${hh}:${mm}`;
}

export function formatMatchSeatLabel(
  seat: SeatId,
  seatAName: string,
  seatBName: string,
  options?: { mode?: MatchMode; deckAName?: string | undefined; deckBName?: string | undefined },
): string {
  const mode = options?.mode;
  const deckA = options?.deckAName;
  const deckB = options?.deckBName;
  if (mode === "solo_mirror" || seatAName === seatBName) {
    const deck = seat === "A" ? deckA : deckB;
    return deck ? `${seat}·${deck}` : `席位 ${seat}`;
  }
  return seat === "A" ? seatAName : seatBName;
}

export function formatReplayTimelineHighlights(
  timeline: ReplayTurnSummary[],
  seatAName: string,
  seatBName: string,
  faces: PublicCardFaces,
  options?: { mode?: MatchMode; deckAName?: string | undefined; deckBName?: string | undefined },
): { turn: number; actor: string; summary: string }[] {
  const seatLabel = (s: SeatId) => formatMatchSeatLabel(s, seatAName, seatBName, options);
  const out: { turn: number; actor: string; summary: string }[] = [];
  for (const turnItem of timeline) {
    for (const ev of turnItem.events) {
      out.push({
        turn: Math.max(1, turnItem.turn),
        actor: seatLabel(ev.seat),
        summary: formatProjectedEvent(ev, seatLabel, faces),
      });
    }
  }
  return out;
}

function mapServerHistoryItem(item: ServerHistoryItem): MatchHistoryRecord {
  const isSoloMirror = item.mode === "solo_mirror";
  const mySeat: SeatId = isSoloMirror ? "A" : (item.seat ?? "A");
  const oppSeat: SeatId = mySeat === "A" ? "B" : "A";
  const myName = mySeat === "A" ? item.seatAName : item.seatBName;
  const oppName = oppSeat === "A" ? item.seatAName : item.seatBName;
  const myDeckName = (mySeat === "A" ? item.seatADeckName : item.seatBDeckName) ?? myName;
  const oppDeckName = (oppSeat === "A" ? item.seatADeckName : item.seatBDeckName) ?? oppName;
  const res: "win" | "loss" | "draw" =
    item.result.winner === "draw" ? "draw" : item.result.winner === mySeat ? "win" : "loss";
  const alignedPrizeScore =
    mySeat === "A"
      ? item.result.prizeScore
      : { A: item.result.prizeScore.B, B: item.result.prizeScore.A };

  return {
    id: item.matchId,
    dateLabel: formatDateLabel(item.endedAt ?? item.createdAt),
    mode: item.mode,
    format: item.format,
    myDeckName,
    opponentName: oppName,
    opponentDeckName: oppDeckName,
    result: res,
    winnerSeat: item.result.winner,
    prizeScore: alignedPrizeScore,
    stats: item.result.stats,
    faces: item.faces,
    keyCardPrintIds: item.result.keyCardPrintIds,
    turnHighlights: formatReplayTimelineHighlights(
      item.result.timeline,
      item.seatAName,
      item.seatBName,
      item.faces,
      { mode: item.mode, deckAName: item.seatADeckName, deckBName: item.seatBDeckName },
    ),
  };
}

function collectObservedKeyPrints(
  envelope: BattleViewEnvelope | null,
  faces: PublicCardFaces,
): number[] {
  if (!envelope) return [];
  const prints: number[] = [];
  for (const s of ["A", "B"] as const) {
    const pl = envelope.view.players[s];
    if (pl.active && !("faceDown" in pl.active)) prints.push(pl.active.print);
    for (const b of pl.bench) {
      if (!("faceDown" in b)) prints.push(b.print);
    }
    prints.push(...pl.discard);
  }
  const unique: number[] = [];
  for (const pid of prints) {
    if (faces[pid] && !unique.includes(pid)) {
      unique.push(pid);
    }
    if (unique.length === 3) break;
  }
  return unique;
}

function buildRemoteLogs(
  envelope: BattleViewEnvelope,
  seatAName: string,
  seatBName: string,
  deckAName: string,
  deckBName: string,
  faces: PublicCardFaces,
): BattleLogEntry[] {
  const labelOpts = { mode: envelope.mode, deckAName, deckBName };
  const seatLabel = (s: SeatId) => formatMatchSeatLabel(s, seatAName, seatBName, labelOpts);
  const startText =
    envelope.mode === "solo_mirror"
      ? `双边试牌：${seatLabel("A")} vs ${seatLabel("B")}`
      : `在线对局：${seatAName} vs ${seatBName}`;
  const logs: BattleLogEntry[] = [
    {
      id: "log-start",
      turn: 0,
      seat: "system",
      text: startText,
    },
  ];
  const eventTurns = envelope.view.eventTurns;
  envelope.recentEvents.forEach((ev, idx) => {
    const turn = eventTurns?.[idx] ?? Math.max(0, envelope.view.turn);
    logs.push({
      id: `log-ev-${idx + 1}`,
      turn,
      seat: ev.seat,
      text: formatProjectedEvent(ev, seatLabel, faces),
      segments: formatProjectedEventSegments(ev, seatLabel, faces),
    });
  });
  return logs;
}

function buildRemoteSnapshot(
  envelope: BattleViewEnvelope,
  meta: ServerMatchMeta | null,
  prev: MatchSnapshot | null,
  roomCodeFallback: string | null,
  faces: PublicCardFaces,
): MatchSnapshot {
  const isSpectator = envelope.observerRole.role !== "player";
  const activeSeat: SeatId =
    envelope.observerRole.role === "player" ? envelope.observerRole.seat : "A";
  const sameMatch = prev && prev.matchId === envelope.matchId;
  const seatAName = meta?.seatAName ?? (sameMatch ? prev.seatAName : "训练家 A");
  const seatBName =
    meta?.seatBName ??
    (sameMatch ? prev.seatBName : envelope.mode === "ai_practice" ? "道馆 AI" : "训练家 B");
  const deckAName = meta?.seatADeckName ?? (sameMatch ? prev.deckAName : seatAName);
  const deckBName = meta?.seatBDeckName ?? (sameMatch ? prev.deckBName : seatBName);
  const roomCode = meta?.roomCode ?? (sameMatch ? (prev.roomCode ?? null) : roomCodeFallback);

  return {
    matchId: envelope.matchId,
    mode: envelope.mode,
    format: envelope.format,
    deckAName,
    deckBName,
    seatAName,
    seatBName,
    aiDifficulty: sameMatch ? prev.aiDifficulty : "tactical",
    activeSeat,
    envelope,
    otherSeatPending:
      envelope.mode === "solo_mirror" &&
      !isSpectator &&
      !envelope.prompt &&
      !envelope.legalActions.length &&
      !envelope.view.result,
    faces,
    logs: buildRemoteLogs(envelope, seatAName, seatBName, deckAName, deckBName, faces),
    ended: Boolean(envelope.view.result || envelope.view.window === "ended"),
    isSpectator,
    roomCode,
  };
}

export function computeDeckAccent(cards: DeckCardEntry[], format: Format): string {
  const counts = new Map<string, number>();
  for (const entry of cards) {
    const meta = cardsForFormat(format)[entry.printId];
    if (!meta) continue;
    const weight = meta.category === "pokemon" ? entry.count * 2 : entry.count;
    counts.set(meta.accentHex, (counts.get(meta.accentHex) ?? 0) + weight);
  }
  let best = "#2F80ED";
  let bestScore = -1;
  for (const [hex, score] of counts.entries()) {
    if (score > bestScore) {
      best = hex;
      bestScore = score;
    }
  }
  return best;
}

/**
 * Hardened deep-merge sanitizer for persisted localStorage payloads.
 * Safely repairs partial/corrupted nested settings, cosmetics, profile, and decks.
 */
export function sanitizePersistedSlice(raw: unknown): {
  authToken: string | null;
  onlineMatchId: string | null;
  account: TrainerAccount;
  soloAutoSwitch: boolean;
  battleAskAttack: boolean;
  battleAimLine: boolean;
  battleSidebarCollapsed: boolean;
  decks: UserDeck[];
  editingDeckId: string;
  friends: FriendItem[];
  friendRequests: FriendRequestItem[];
  history: MatchHistoryRecord[];
} {
  const obj = isRecord(raw) ? raw : {};

  const authToken =
    typeof obj.authToken === "string" && obj.authToken.trim().length > 0 ? obj.authToken : null;
  const onlineMatchId =
    typeof obj.onlineMatchId === "string" && obj.onlineMatchId.trim().length > 0
      ? obj.onlineMatchId
      : null;

  let decks: UserDeck[];
  if (Array.isArray(obj.decks)) {
    decks = obj.decks.flatMap((item): UserDeck[] => {
      if (!isRecord(item) || typeof item.id !== "string" || !item.id.trim()) return [];
      if (typeof item.format !== "string" || !item.format.trim()) return [];
      const format = item.format;
      const rawCards = Array.isArray(item.cards)
        ? item.cards.flatMap((c): DeckCardEntry[] => {
            if (
              !isRecord(c) ||
              typeof c.printId !== "number" ||
              typeof c.count !== "number" ||
              !Number.isSafeInteger(c.printId) ||
              !Number.isSafeInteger(c.count) ||
              c.count < 1 ||
              c.printId < 1
            ) {
              return [];
            }
            return [{ printId: c.printId, count: c.count }];
          })
        : [];
      const safeCards = validDraft(rawCards) ? rawCards : [];
      return [
        {
          id: item.id,
          revision:
            typeof item.revision === "number" &&
            Number.isSafeInteger(item.revision) &&
            item.revision > 0
              ? item.revision
              : 1,
          name:
            typeof item.name === "string" && item.name.trim()
              ? item.name.slice(0, 64)
              : "未命名卡组",
          format,
          accentHex:
            typeof item.accentHex === "string" && /^#[0-9a-fA-F]{6}$/.test(item.accentHex)
              ? item.accentHex
              : computeDeckAccent(safeCards, format),
          cards: safeCards,
          updatedAt: typeof item.updatedAt === "string" ? item.updatedAt : "刚刚",
        },
      ];
    });
  } else {
    decks = cloneInitialDecks();
  }

  const rawAcc = isRecord(obj.account) ? obj.account : {};
  const rawCos = isRecord(rawAcc.cosmetics) ? rawAcc.cosmetics : {};
  const rawSet = isRecord(rawAcc.settings) ? rawAcc.settings : {};

  const cosmetics: TrainerCosmetics = {
    cardBackId:
      typeof rawCos.cardBackId === "string" && VALID_CARD_BACKS.has(rawCos.cardBackId)
        ? (rawCos.cardBackId as CardBackId)
        : DEFAULT_COSMETICS.cardBackId,
    playmatId:
      typeof rawCos.playmatId === "string" && VALID_PLAYMATS.has(rawCos.playmatId)
        ? (rawCos.playmatId as PlaymatId)
        : DEFAULT_COSMETICS.playmatId,
    coinId:
      typeof rawCos.coinId === "string" && VALID_COINS.has(rawCos.coinId)
        ? (rawCos.coinId as CoinId)
        : DEFAULT_COSMETICS.coinId,
  };

  const settings: TrainerSettings = {
    animationSpeed: rawSet.animationSpeed === "fast" ? "fast" : "standard",
    dragSensitivity:
      typeof rawSet.dragSensitivity === "number" &&
      Number.isFinite(rawSet.dragSensitivity) &&
      rawSet.dragSensitivity >= 0.5 &&
      rawSet.dragSensitivity <= 2
        ? rawSet.dragSensitivity
        : DEFAULT_SETTINGS.dragSensitivity,
    autoSkip: typeof rawSet.autoSkip === "boolean" ? rawSet.autoSkip : DEFAULT_SETTINGS.autoSkip,
    hoverPreview:
      typeof rawSet.hoverPreview === "boolean"
        ? rawSet.hoverPreview
        : DEFAULT_SETTINGS.hoverPreview,
    sfxEnabled:
      typeof rawSet.sfxEnabled === "boolean" ? rawSet.sfxEnabled : DEFAULT_SETTINGS.sfxEnabled,
    bgmEnabled:
      typeof rawSet.bgmEnabled === "boolean" ? rawSet.bgmEnabled : DEFAULT_SETTINGS.bgmEnabled,
    volume:
      typeof rawSet.volume === "number" &&
      Number.isFinite(rawSet.volume) &&
      rawSet.volume >= 0 &&
      rawSet.volume <= 100
        ? Math.round(rawSet.volume)
        : DEFAULT_SETTINGS.volume,
    allowInvites:
      typeof rawSet.allowInvites === "boolean"
        ? rawSet.allowInvites
        : DEFAULT_SETTINGS.allowInvites,
    allowSpectate:
      typeof rawSet.allowSpectate === "boolean"
        ? rawSet.allowSpectate
        : DEFAULT_SETTINGS.allowSpectate,
  };

  const firstDeckId = decks[0]?.id ?? "";
  const rawDefaultDeckId = typeof rawAcc.defaultDeckId === "string" ? rawAcc.defaultDeckId : "";
  const repairedDefaultDeckId = decks.some((d) => d.id === rawDefaultDeckId)
    ? rawDefaultDeckId
    : firstDeckId;

  const account: TrainerAccount = {
    loggedIn: typeof rawAcc.loggedIn === "boolean" ? rawAcc.loggedIn : DEFAULT_ACCOUNT.loggedIn,
    onboarded: typeof rawAcc.onboarded === "boolean" ? rawAcc.onboarded : DEFAULT_ACCOUNT.onboarded,
    guest: typeof rawAcc.guest === "boolean" ? rawAcc.guest : DEFAULT_ACCOUNT.guest,
    trainerId:
      typeof rawAcc.trainerId === "string" && /^#OPD-[A-Z0-9]{4}$/.test(rawAcc.trainerId)
        ? rawAcc.trainerId
        : DEFAULT_ACCOUNT.trainerId,
    nickname:
      typeof rawAcc.nickname === "string" && rawAcc.nickname.trim()
        ? rawAcc.nickname.slice(0, 24)
        : DEFAULT_ACCOUNT.nickname,
    avatar:
      typeof rawAcc.avatar === "string" && VALID_AVATARS.has(rawAcc.avatar)
        ? (rawAcc.avatar as AvatarAttribute)
        : DEFAULT_ACCOUNT.avatar,
    defaultDeckId: repairedDefaultDeckId,
    cosmetics,
    settings,
  };

  const rawEditing = typeof obj.editingDeckId === "string" ? obj.editingDeckId : "";
  const editingDeckId = decks.some((d) => d.id === rawEditing) ? rawEditing : firstDeckId;

  const friends = Array.isArray(obj.friends) ? (obj.friends as FriendItem[]) : INITIAL_FRIENDS;
  const friendRequests = Array.isArray(obj.friendRequests)
    ? (obj.friendRequests as FriendRequestItem[])
    : INITIAL_REQUESTS;
  const history = INITIAL_HISTORY; // History is always refreshed from authenticated match records.

  const soloAutoSwitch = typeof obj.soloAutoSwitch === "boolean" ? obj.soloAutoSwitch : true;
  const battleAskAttack = typeof obj.battleAskAttack === "boolean" ? obj.battleAskAttack : false;
  const battleAimLine = typeof obj.battleAimLine === "boolean" ? obj.battleAimLine : true;
  const battleSidebarCollapsed =
    typeof obj.battleSidebarCollapsed === "boolean" ? obj.battleSidebarCollapsed : false;

  return {
    authToken,
    onlineMatchId,
    account,
    soloAutoSwitch,
    battleAskAttack,
    battleAimLine,
    battleSidebarCollapsed,
    decks,
    editingDeckId,
    friends,
    friendRequests,
    history,
  };
}

interface DojoStoreState {
  route: AppRoute;
  lobbyMode: MatchMode;
  authToken: string | null;
  serverOnline: boolean;
  sessionInitialized: boolean;
  onlineMatchId: string | null;
  activeRoom: ServerFriendRoom | null;
  matchmakingActive: boolean;
  spectatingMatchId: string | null;
  spectatingRoomCode: string | null;
  pausedReason: string | null;

  account: TrainerAccount;
  decks: UserDeck[];
  deckRevision: number;
  editingDeckId: string;
  friends: FriendItem[];
  friendRequests: FriendRequestItem[];
  incomingInvite: IncomingDuelInvite | null;
  history: MatchHistoryRecord[];
  zoomCard: CardPresentation | null;
  zoomCollection: CardZoomCollection | null;
  toastMessage: string | null;

  // Active match replacement confirmation prompt
  pendingMatchRequest: StartMatchParams | null;

  // Live match runtime (strictly observer-scoped; never persisted)
  activeMatch: MatchSnapshot | null;
  lastResult: ClientMatchResultSummary | null;
  lastResultFaces: PublicCardFaces;
  lastResultRole: ResultViewerRole;
  lastResultMeta: LastResultMeta | null;
  lastMatchLogs: BattleLogEntry[];
  commandPending: boolean;
  matchError: string | null;
  soloAutoSwitch: boolean;
  setSoloAutoSwitch: (value: boolean) => void;
  battleAskAttack: boolean;
  setBattleAskAttack: (value: boolean) => void;
  battleAimLine: boolean;
  setBattleAimLine: (value: boolean) => void;
  battleSidebarCollapsed: boolean;
  setBattleSidebarCollapsed: (value: boolean) => void;

  // Lifecycle & Server sync
  initializeSession: () => Promise<void>;
  refreshDecks: () => Promise<void>;
  refreshFriends: () => Promise<void>;
  refreshMatchHistory: () => Promise<void>;
  fetchMatchReplay: (matchId: string) => Promise<ServerReplayResponse | null>;

  // Navigation & global UI
  profileEntry: { section: "settings" | "history"; match?: MatchHistoryRecord } | null;
  openProfile: (section: "settings" | "history", match?: MatchHistoryRecord) => void;
  setRoute: (route: AppRoute) => void;
  setLobbyMode: (mode: MatchMode) => void;
  openLobbyWithMode: (mode: MatchMode) => void;
  setZoomCard: (card: CardPresentation | null) => void;
  setZoomCollection: (collection: CardZoomCollection | null) => void;
  showToast: (msg: string) => void;
  clearToast: () => void;

  // Auth & onboarding
  loginWithAccount: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  registerAccount: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  loginAsGuest: () => Promise<{ ok: boolean; error?: string }>;
  completeOnboarding: (nickname: string, avatar: AvatarAttribute) => Promise<void>;
  logout: () => void;
  updateProfile: (
    patch: Partial<Pick<TrainerAccount, "nickname" | "avatar" | "defaultDeckId">>,
  ) => void;
  updateCosmetics: (patch: Partial<TrainerCosmetics>) => void;
  updateSettings: (patch: Partial<TrainerSettings>) => void;

  // Decks
  setEditingDeckId: (deckId: string) => void;
  createDeck: (name: string, format: Format, cards?: DeckCardEntry[]) => UserDeck;
  updateDeck: (
    deckId: string,
    patch: Partial<Pick<UserDeck, "name" | "format" | "cards" | "accentHex">>,
  ) => void;
  duplicateDeck: (deckId: string) => UserDeck | null;
  deleteDeck: (deckId: string) => void;

  // Social & Friend Challenge
  addFriendById: (trainerId: string) => boolean;
  respondFriendRequest: (id: string, accept: boolean) => void;
  shareDeckWithFriend: (toTrainerId: string, deckId: string) => Promise<boolean>;
  challengeFriend: (friend: FriendItem, deckId: string, format: Format) => Promise<boolean>;
  dismissInvite: () => void;

  // Online Matchmaking, Friend Rooms & Spectating
  joinMatchmaking: (deckId: string, format: Format) => Promise<boolean>;
  leaveMatchmaking: () => void;
  createFriendRoom: (deckId: string, format: Format, spectators: boolean) => Promise<boolean>;
  joinFriendRoom: (roomCode: string, deckId: string, format?: Format) => Promise<boolean>;
  leaveFriendRoom: (roomCode: string) => void;
  setFriendRoomReady: (roomCode: string, ready: boolean) => void;
  spectateFriendRoom: (roomCode: string) => Promise<boolean>;
  exitSpectate: () => void;

  // Battle runtime actions
  startMatch: (params: StartMatchParams) => boolean;
  confirmReplaceMatch: () => void;
  cancelReplaceMatch: () => void;
  setActiveSeat: (seat: SeatId) => void;
  dispatchBattleAction: (seat: SeatId, action: Action) => Promise<boolean>;
  dispatchBattleDecision: (seat: SeatId, decision: Decision) => Promise<boolean>;
  concedeMatch: () => void;
  clearActiveMatch: () => void;
}

let clientCmdSeq = 1;
let sessionGeneration = 0;
const matchMetaCache = new Map<string, ServerMatchMeta>();
const deckIdAliasMap = new Map<string, string>();
const expectedMatchIds = new Set<string>();
const lastObserverVersion = new Map<string, number>();
let pendingChallengeTarget: { trainerId: string; nickname: string; format: Format } | null = null;
let profilePatchQueue: Promise<unknown> = Promise.resolve();
let deckSyncQueue: Promise<unknown> = Promise.resolve();
let remoteHandlersRegistered = false;

function nextClientCommandId(prefix: string): string {
  const id = `cli-${prefix}-${Date.now().toString(36)}-${clientCmdSeq}`;
  clientCmdSeq += 1;
  return id;
}

function createRequestId(): string {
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
  return nextClientCommandId("req");
}

async function retryLostResponse<T>(send: () => Promise<T>): Promise<T> {
  try {
    return await send();
  } catch (error) {
    if (error instanceof ApiError && error.status < 500) throw error;
    return send();
  }
}
function resolveRemoteDeckId(localId: string): string {
  return deckIdAliasMap.get(localId) ?? localId;
}

function applyServerProfileToAccount(
  profile: TrainerProfile,
  prev: TrainerAccount,
  decks: UserDeck[],
): TrainerAccount {
  const normalizedDefault = profile.defaultDeckId
    ? normalizeServerDeckId(profile.defaultDeckId)
    : (decks[0]?.id ?? "");
  return {
    loggedIn: true,
    onboarded: profile.onboarded ?? false,
    guest: profile.guest,
    trainerId: profile.trainerId,
    nickname: profile.nickname,
    avatar: VALID_AVATARS.has(profile.avatar) ? profile.avatar : prev.avatar,
    defaultDeckId: decks.some((d) => d.id === normalizedDefault)
      ? normalizedDefault
      : (decks[0]?.id ?? ""),
    cosmetics: normalizeCosmeticsFromServer(profile.cosmetics),
    settings: normalizeSettingsFromServer(profile.settings, prev.settings),
  };
}

export const useDojoStore = create<DojoStoreState>()(
  persist(
    (set, get) => {
      const isSessionCurrent = (gen: number, token: string | null): boolean =>
        gen === sessionGeneration && token === get().authToken;

      const enqueueProfileSync = (fn: () => Promise<unknown>): void => {
        const gen = sessionGeneration;
        const token = get().authToken;
        profilePatchQueue = profilePatchQueue
          .then(async () => {
            if (!isSessionCurrent(gen, token)) return;
            await fn();
          })
          .catch(() => undefined);
      };

      let deckGeneration = 0;
      const enqueueDeckSync = (fn: () => Promise<unknown>): void => {
        const gen = sessionGeneration;
        const token = get().authToken;
        const generation = deckGeneration;
        deckSyncQueue = deckSyncQueue
          .then(async () => {
            if (!isSessionCurrent(gen, token) || generation !== deckGeneration) return;
            await fn();
          })
          .catch(async (error) => {
            if (!isSessionCurrent(gen, token)) return;
            // A stale patch must not be replayed against the winning revision.
            deckGeneration++;
            set({
              toastMessage:
                error instanceof ApiError && error.status === 409
                  ? "卡组已在其他页面修改，正在重新加载。"
                  : "卡组保存失败，请检查网络。",
            });
            await get().refreshDecks();
          });
      };

      const leaveSpectateChannelIfActive = (): void => {
        const { spectatingMatchId, spectatingRoomCode } = get();
        if (spectatingMatchId || spectatingRoomCode) {
          remoteClient.emitSpectateLeave({
            ...(spectatingMatchId ? { matchId: spectatingMatchId } : {}),
            ...(spectatingRoomCode ? { roomCode: spectatingRoomCode } : {}),
          });
          if (spectatingMatchId) {
            expectedMatchIds.delete(spectatingMatchId);
          }
          remoteClient.setReconnectContext({
            matchId: get().onlineMatchId,
            spectateRoomCode: null,
          });
          set({ spectatingMatchId: null, spectatingRoomCode: null });
        }
      };

      const isAuthorizedMatch = (matchId: string, isSpectatorView: boolean): boolean => {
        const state = get();
        if (
          expectedMatchIds.has(matchId) ||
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
      };

      const applyRemoteBattleView = (
        envelope: BattleViewEnvelope,
        metaOverride: ServerMatchMeta | null | undefined,
        forceRoute: AppRoute | undefined,
        faces: PublicCardFaces,
      ): void => {
        const state = get();
        const isSpectator = envelope.observerRole.role !== "player";

        if (!isAuthorizedMatch(envelope.matchId, isSpectator)) {
          return;
        }

        const observerKey =
          envelope.matchId +
          ":" +
          (envelope.observerRole.role === "player" ? envelope.observerRole.seat : "public");
        const prevObs = lastObserverVersion.get(observerKey) ?? -1;
        if (envelope.observerVersion < prevObs) {
          return;
        }
        lastObserverVersion.set(observerKey, envelope.observerVersion);
        expectedMatchIds.add(envelope.matchId);

        if (metaOverride) {
          matchMetaCache.set(envelope.matchId, metaOverride);
        }
        const cachedMeta = metaOverride ?? matchMetaCache.get(envelope.matchId) ?? null;
        const prev = state.activeMatch;
        const snapshot = buildRemoteSnapshot(
          envelope,
          cachedMeta,
          prev,
          state.spectatingRoomCode ?? state.activeRoom?.roomCode ?? null,
          faces,
        );
        // Fetch full match metadata once per matchId so real player & deck names appear
        if (!cachedMeta && state.serverOnline && state.authToken) {
          const gen = sessionGeneration;
          const tok = state.authToken;
          void apiClient
            .getMatchView(envelope.matchId)
            .then(({ matchMeta }) => {
              if (!isSessionCurrent(gen, tok)) return;
              matchMetaCache.set(envelope.matchId, matchMeta);
              const latest = get().activeMatch;
              if (latest && latest.matchId === envelope.matchId) {
                set({
                  activeMatch: buildRemoteSnapshot(
                    latest.envelope,
                    matchMeta,
                    latest,
                    matchMeta.roomCode,
                    latest.faces,
                  ),
                  ...(matchMeta.status === "paused_unresolved"
                    ? { pausedReason: PAUSED_RULING_MESSAGE }
                    : {}),
                });
              }
            })
            .catch(() => undefined);
        }

        const isNewMatch = prev?.matchId !== envelope.matchId;
        const shouldAutoNavigate =
          Boolean(forceRoute) ||
          isNewMatch ||
          state.route === "prematch" ||
          state.route === "play" ||
          state.route === "login" ||
          state.route === "onboard" ||
          state.route === "battle";

        const isPaused = cachedMeta?.status === "paused_unresolved";
        const targetRoute: AppRoute =
          forceRoute ??
          (isPaused
            ? "battle"
            : snapshot.ended
              ? isSpectator
                ? "battle"
                : "result"
              : envelope.view.turn > 0
                ? "battle"
                : "prematch");

        set({
          activeMatch: snapshot,
          ...(isNewMatch ||
          prev?.activeSeat !== snapshot.activeSeat ||
          prev?.isSpectator !== snapshot.isSpectator
            ? { zoomCard: null, zoomCollection: null }
            : {}),
          matchError: null,
          matchmakingActive: false,
          ...(isPaused ? { pausedReason: PAUSED_RULING_MESSAGE } : {}),
          ...(isSpectator
            ? { spectatingMatchId: envelope.matchId }
            : {
                onlineMatchId: snapshot.ended ? null : envelope.matchId,
                activeRoom: null,
              }),
          ...(shouldAutoNavigate ? { route: targetRoute } : {}),
        });

        if (isSpectator) {
          remoteClient.setReconnectContext({
            matchId: null,
            spectateRoomCode: state.spectatingRoomCode,
          });
        } else {
          remoteClient.setReconnectContext({
            matchId: snapshot.ended || snapshot.mode === "solo_mirror" ? null : envelope.matchId,
            spectateRoomCode: null,
          });
        }
      };

      const applyRemoteBattleResult = (
        summary: MatchResultSummary,
        faces: PublicCardFaces,
      ): void => {
        const state = get();
        const current = state.activeMatch?.matchId === summary.matchId ? state.activeMatch : null;
        const matchesActivePlayer =
          state.onlineMatchId === summary.matchId ||
          (!current?.isSpectator && current?.matchId === summary.matchId);
        const matchesSpectator =
          state.spectatingMatchId === summary.matchId ||
          (Boolean(current?.isSpectator) && current?.matchId === summary.matchId);

        if (!matchesActivePlayer && !matchesSpectator) {
          return;
        }

        expectedMatchIds.delete(summary.matchId);

        const cachedMeta = matchMetaCache.get(summary.matchId);
        const mode = cachedMeta?.mode ?? current?.mode ?? "online_matchmaking";
        const seatAName = cachedMeta?.seatAName ?? current?.seatAName ?? "训练家 A";
        const seatBName = cachedMeta?.seatBName ?? current?.seatBName ?? "训练家 B";
        const deckAName = cachedMeta?.seatADeckName ?? current?.deckAName ?? seatAName;
        const deckBName = cachedMeta?.seatBDeckName ?? current?.deckBName ?? seatBName;
        const labelOpts = { mode, deckAName, deckBName };
        const labelA = formatMatchSeatLabel("A", seatAName, seatBName, labelOpts);
        const labelB = formatMatchSeatLabel("B", seatAName, seatBName, labelOpts);
        const keyCardPrintIds =
          summary.keyCardPrintIds.length > 0
            ? summary.keyCardPrintIds
            : collectObservedKeyPrints(current?.envelope ?? null, faces);

        const clientSummary: ClientMatchResultSummary = {
          ...summary,
          keyCardPrintIds,
        };

        const resultMeta: LastResultMeta = {
          matchId: summary.matchId,
          mode,
          seatAName,
          seatBName,
          deckAName,
          deckBName,
        };

        const logs: BattleLogEntry[] = [
          {
            id: "log-start",
            turn: 0,
            seat: "system",
            text:
              mode === "solo_mirror"
                ? `双边试牌：${labelA} vs ${labelB}`
                : `在线对局：${seatAName} vs ${seatBName}`,
          },
          ...formatReplayTimelineHighlights(
            summary.timeline,
            seatAName,
            seatBName,
            faces,
            labelOpts,
          ).map((h, idx) => ({
            id: `res-ev-${idx + 1}`,
            turn: h.turn,
            seat: (h.actor === labelA ? "A" : "B") as SeatId,
            text: h.summary,
          })),
        ];

        if (matchesSpectator) {
          leaveSpectateChannelIfActive();
          remoteClient.setReconnectContext({ matchId: null, spectateRoomCode: null });
          set({
            lastResult: clientSummary,
            lastResultFaces: faces,
            lastResultRole: "spectator",
            lastResultMeta: resultMeta,
            lastMatchLogs: logs,
            spectatingMatchId: null,
            spectatingRoomCode: null,
            activeMatch: null,
            pausedReason: null,
            route: "result",
            toastMessage: "观战的对局已结束",
          });
          return;
        }

        const isSoloMirror = mode === "solo_mirror";
        const mySeat: SeatId = isSoloMirror
          ? "A"
          : current?.envelope.observerRole.role === "player"
            ? current.envelope.observerRole.seat
            : (cachedMeta?.seat ?? "A");
        const oppName = mySeat === "A" ? seatBName : seatAName;
        const myDeckName = mySeat === "A" ? deckAName : deckBName;
        const oppDeckName = mySeat === "A" ? deckBName : deckAName;

        const alignedPrizeScore =
          mySeat === "A"
            ? summary.prizeScore
            : { A: summary.prizeScore.B, B: summary.prizeScore.A };

        const matchFormat = cachedMeta?.format ?? current?.format;
        // A result may arrive before the first view. In that case let authenticated
        // history supply the format rather than guessing from the current catalog.
        const record: MatchHistoryRecord | null = matchFormat
          ? {
              id: summary.matchId,
              dateLabel: "刚刚",
              mode,
              format: matchFormat,
              myDeckName,
              opponentName: oppName,
              opponentDeckName: oppDeckName,
              result:
                summary.winner === "draw" ? "draw" : summary.winner === mySeat ? "win" : "loss",
              winnerSeat: summary.winner,
              prizeScore: alignedPrizeScore,
              stats: summary.stats,
              keyCardPrintIds,
              faces,
              turnHighlights: formatReplayTimelineHighlights(
                summary.timeline,
                seatAName,
                seatBName,
                faces,
                labelOpts,
              ),
            }
          : null;

        remoteClient.setReconnectContext({ matchId: null, spectateRoomCode: null });

        set((prev) => ({
          lastResult: clientSummary,
          lastResultFaces: faces,
          lastResultRole: mySeat,
          lastResultMeta: resultMeta,
          lastMatchLogs: logs.length > 1 ? logs : (current?.logs ?? logs),
          onlineMatchId: null,
          activeRoom: null,
          pausedReason: null,
          matchError: null,
          activeMatch: current ? { ...current, ended: true } : null,
          history: record
            ? [record, ...prev.history.filter((h) => h.id !== record.id)].slice(0, 30)
            : prev.history,
          route: "result",
        }));

        void get().refreshMatchHistory();
      };

      let reading = 0;
      let starting = false;

      async function refreshBoard(id: string, seat?: SeatId) {
        const ticket = ++reading,
          gen = sessionGeneration,
          token = get().authToken;
        const response = await apiClient.getMatchView(id, seat);
        if (
          ticket !== reading ||
          !isSessionCurrent(gen, token) ||
          get().activeMatch?.matchId !== id
        )
          return;
        applyRemoteBattleView(response.envelope, response.matchMeta, undefined, response.faces);
        if (response.result) applyRemoteBattleResult(response.result, response.faces);
      }
      async function send(seat: SeatId, cmd: ClientCommandEnvelope) {
        const current = get().activeMatch;
        if (
          !current ||
          current.activeSeat !== seat ||
          current.ended ||
          current.isSpectator ||
          get().commandPending ||
          get().pausedReason
        )
          return false;
        const gen = sessionGeneration,
          token = get().authToken;
        const mirror = current.mode === "solo_mirror";
        set({ commandPending: true });
        try {
          const { ack, viaHttp } = mirror
            ? {
                ack: await retryLostResponse(() =>
                  apiClient.submitMatchCommand(cmd.matchId, cmd, seat),
                ),
                viaHttp: true,
              }
            : await remoteClient.sendBattleCommand(cmd);
          if (!isSessionCurrent(gen, token) || get().activeMatch?.matchId !== cmd.matchId)
            return false;
          if (viaHttp || ack.status === "stale")
            await refreshBoard(cmd.matchId, mirror && !get().soloAutoSwitch ? seat : undefined);
          if (ack.status !== "accepted" && ack.status !== "idempotent_replay") {
            set({
              matchError: ack.status === "stale" ? "对局已更新，请重新选择" : "操作未通过规则校验",
              ...(ack.status === "unresolved_ruling"
                ? { pausedReason: PAUSED_RULING_MESSAGE }
                : {}),
            });
            return false;
          }
          set({ matchError: null });
          return true;
        } catch {
          if (isSessionCurrent(gen, token)) {
            await refreshBoard(cmd.matchId).catch(() => undefined);
            set({ matchError: "指令发送失败，请检查网络连接" });
          }
          return false;
        } finally {
          set({ commandPending: false });
        }
      }
      const registerRemoteHandlersOnce = () => {
        if (remoteHandlersRegistered) return;
        remoteHandlersRegistered = true;

        remoteClient.setHandlers({
          onConnect: () => {
            const active = get().activeMatch;
            if (active?.mode === "solo_mirror" && !active.ended)
              void refreshBoard(active.matchId, active.activeSeat).catch(() => undefined);
          },
          onBattleChanged: ({ matchId, seat }) => {
            const active = get().activeMatch;
            if (
              !get().commandPending &&
              active?.matchId === matchId &&
              active.activeSeat === seat &&
              !active.ended
            )
              void refreshBoard(matchId, seat).catch(() => undefined);
          },
          onQueueMatched: ({ matchId }) => {
            expectedMatchIds.add(matchId);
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
              expectedMatchIds.add(room.matchId);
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
              pendingChallengeTarget &&
              room.host === state.account.trainerId &&
              !room.guest &&
              !room.matchId
            ) {
              const target = pendingChallengeTarget;
              pendingChallengeTarget = null;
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
            applyRemoteBattleView(envelope, undefined, undefined, faces);
          },

          onBattleResult: (summary, faces) => {
            applyRemoteBattleResult(summary, faces);
          },

          onBattleError: (payload) => {
            const state = get();
            if (!payload.matchId) pendingChallengeTarget = null;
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
        });
      };

      const hydrateFromServerAuth = async (
        token: string,
        profile: TrainerProfile | null,
        gen: number,
        explicitRoute?: AppRoute,
      ): Promise<boolean> => {
        setApiAuthToken(token);
        registerRemoteHandlersOnce();
        remoteClient.connect(token);

        const decks = (await apiClient.listDecks()).map(mapServerDeck);
        if (gen !== sessionGeneration) return false;
        const resolvedProfile = profile ?? (await apiClient.getMe()).profile;
        if (gen !== sessionGeneration) return false;

        const nextAccount = applyServerProfileToAccount(resolvedProfile, get().account, decks);

        set((state) => {
          const nextRoute: AppRoute = explicitRoute
            ? explicitRoute
            : !nextAccount.onboarded
              ? "onboard"
              : state.route === "login" || state.route === "onboard"
                ? "home"
                : state.route;
          return {
            authToken: token,
            serverOnline: true,
            account: nextAccount,
            decks,
            deckRevision: state.deckRevision + 1,
            editingDeckId: decks.some((d) => d.id === state.editingDeckId)
              ? state.editingDeckId
              : (decks[0]?.id ?? ""),
            route: nextRoute,
          };
        });

        void get().refreshFriends();
        void get().refreshMatchHistory();
        return true;
      };

      return {
        route: "login",
        commandPending: false,
        lobbyMode: "online_matchmaking",
        authToken: null,
        serverOnline: false,
        sessionInitialized: false,
        onlineMatchId: null,
        activeRoom: null,
        matchmakingActive: false,
        spectatingMatchId: null,
        spectatingRoomCode: null,
        pausedReason: null,

        account: DEFAULT_ACCOUNT,
        decks: INITIAL_DECKS,
        deckRevision: 1,
        editingDeckId: "",
        friends: INITIAL_FRIENDS,
        friendRequests: INITIAL_REQUESTS,
        incomingInvite: null,
        history: INITIAL_HISTORY,
        zoomCard: null,
        zoomCollection: null,
        toastMessage: null,

        pendingMatchRequest: null,

        activeMatch: null,
        lastResult: null,
        lastResultFaces: {},
        lastResultRole: "A",
        lastResultMeta: null,
        lastMatchLogs: [],
        matchError: null,
        soloAutoSwitch: true,
        setSoloAutoSwitch: (soloAutoSwitch) => {
          set({ soloAutoSwitch });
          if (soloAutoSwitch) {
            const current = get().activeMatch;
            if (
              current &&
              current.mode === "solo_mirror" &&
              !current.ended &&
              !current.isSpectator &&
              current.otherSeatPending &&
              !get().commandPending
            ) {
              const nextSeat: SeatId = current.activeSeat === "A" ? "B" : "A";
              get().setActiveSeat(nextSeat);
            }
          }
        },
        battleAskAttack: false,
        setBattleAskAttack: (battleAskAttack) => set({ battleAskAttack }),
        battleAimLine: true,
        setBattleAimLine: (battleAimLine) => set({ battleAimLine }),
        battleSidebarCollapsed: false,
        setBattleSidebarCollapsed: (battleSidebarCollapsed) => set({ battleSidebarCollapsed }),

        initializeSession: async () => {
          const gen = sessionGeneration;
          const online = await probeServerHealth();
          if (gen !== sessionGeneration) return;
          set({ serverOnline: online });
          if (!online) {
            set({ sessionInitialized: true });
            return;
          }

          registerRemoteHandlersOnce();
          const token = get().authToken;
          if (!token) {
            set({ sessionInitialized: true });
            return;
          }

          setApiAuthToken(token);
          try {
            const { profile } = await apiClient.getMe();
            if (gen !== sessionGeneration) return;
            const ok = await hydrateFromServerAuth(token, profile, gen);
            if (!ok || !isSessionCurrent(gen, token)) return;

            const { matches } = await apiClient.listActiveMatches();
            if (!isSessionCurrent(gen, token)) return;

            const persistedId = get().onlineMatchId;
            const activeMeta =
              (persistedId ? matches.find((m) => m.matchId === persistedId) : undefined) ??
              matches[0];

            if (activeMeta) {
              expectedMatchIds.add(activeMeta.matchId);
              matchMetaCache.set(activeMeta.matchId, activeMeta);
              const viewRes = await apiClient.getMatchView(activeMeta.matchId);
              if (!isSessionCurrent(gen, token)) return;

              const isPaused = viewRes.matchMeta.status === "paused_unresolved";
              applyRemoteBattleView(
                viewRes.envelope,
                viewRes.matchMeta,
                isPaused ? "battle" : undefined,
                viewRes.faces,
              );

              if (viewRes.result) {
                applyRemoteBattleResult(viewRes.result, viewRes.faces);
              } else if (activeMeta.mode !== "solo_mirror") {
                remoteClient.setReconnectContext({
                  matchId: viewRes.matchMeta.matchId,
                  spectateRoomCode: null,
                });
                await remoteClient.ensureConnected(token);
                if (isSessionCurrent(gen, token)) {
                  remoteClient.joinBattle(viewRes.matchMeta.matchId);
                }
              }
            } else {
              set({ onlineMatchId: null });
            }
          } catch (err) {
            if (!isSessionCurrent(gen, token)) return;
            if (err instanceof ApiError && err.status === 401) {
              get().logout();
            }
          } finally {
            if (gen === sessionGeneration) {
              set({ sessionInitialized: true });
            }
          }
        },

        refreshDecks: async () => {
          const { serverOnline, authToken } = get();
          if (!serverOnline || !authToken) return;
          const gen = sessionGeneration;
          try {
            const remoteDecks = await apiClient.listDecks();
            if (!isSessionCurrent(gen, authToken)) return;
            {
              const mapped = remoteDecks.map(mapServerDeck);
              set((state) => ({
                decks: mapped,
                deckRevision: state.deckRevision + 1,
                editingDeckId: mapped.some((d) => d.id === state.editingDeckId)
                  ? state.editingDeckId
                  : (mapped[0]?.id ?? ""),
                account: {
                  ...state.account,
                  defaultDeckId: mapped.some((d) => d.id === state.account.defaultDeckId)
                    ? state.account.defaultDeckId
                    : (mapped[0]?.id ?? ""),
                },
              }));
            }
          } catch {
            // ignore transient sync failure
          }
        },

        refreshFriends: async () => {
          const { serverOnline, authToken } = get();
          if (!serverOnline || !authToken) return;
          const gen = sessionGeneration;
          try {
            const { friends, requests } = await apiClient.listFriends();
            if (!isSessionCurrent(gen, authToken)) return;
            const myId = get().account.trainerId;
            set({
              friends: friends.map(mapServerFriend),
              friendRequests: requests.filter((r) => r.to === myId).map(mapServerFriendRequest),
            });
          } catch {
            // ignore
          }
        },

        refreshMatchHistory: async () => {
          const { serverOnline, authToken } = get();
          if (!serverOnline || !authToken) return;
          const gen = sessionGeneration;
          try {
            const { history } = await apiClient.listMatchHistory();
            if (!isSessionCurrent(gen, authToken)) return;
            const mapped = history.map(mapServerHistoryItem);
            set({ history: mapped });
          } catch {
            // ignore
          }
        },

        fetchMatchReplay: async (matchId) => {
          const { serverOnline, authToken } = get();
          if (!serverOnline || !authToken) return null;
          try {
            return await apiClient.getMatchReplay(matchId);
          } catch {
            return null;
          }
        },

        profileEntry: null,
        openProfile: (section, match) =>
          set({ route: "profile", profileEntry: { section, ...(match ? { match } : {}) } }),
        setRoute: (route) => set({ route, profileEntry: null }),
        setLobbyMode: (lobbyMode) => set({ lobbyMode }),
        openLobbyWithMode: (lobbyMode) => set({ lobbyMode, route: "play" }),
        setZoomCard: (zoomCard) => set({ zoomCard, zoomCollection: null }),
        setZoomCollection: (zoomCollection) => set({ zoomCollection, zoomCard: null }),
        showToast: (toastMessage) => set({ toastMessage }),
        clearToast: () => set({ toastMessage: null }),

        loginWithAccount: async (email, password) => {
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
          sessionGeneration += 1;
          const gen = sessionGeneration;
          expectedMatchIds.clear();
          lastObserverVersion.clear();
          try {
            const res = await apiClient.login(trimmedEmail, password);
            if (gen !== sessionGeneration) return { ok: false };
            await hydrateFromServerAuth(res.token, res.profile, gen);
            return { ok: true };
          } catch (err) {
            const msg =
              err instanceof ApiError && err.status === 401
                ? "邮箱或密码错误，请重新输入"
                : "登录失败，请检查邮箱与密码";
            return { ok: false, error: msg };
          }
        },

        registerAccount: async (email, password) => {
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
          sessionGeneration += 1;
          const gen = sessionGeneration;
          expectedMatchIds.clear();
          lastObserverVersion.clear();
          try {
            const res = await apiClient.register(trimmedEmail, password);
            if (gen !== sessionGeneration) return { ok: false };
            await hydrateFromServerAuth(res.token, res.profile, gen, "onboard");
            return { ok: true };
          } catch (err) {
            const msg =
              err instanceof ApiError && err.status === 409
                ? "该邮箱已被注册，请切换登录"
                : "注册失败，请检查邮箱格式与密码（至少 8 位）";
            return { ok: false, error: msg };
          }
        },

        loginAsGuest: async () => {
          const online = await probeServerHealth(true);
          set({ serverOnline: online });
          sessionGeneration += 1;
          const gen = sessionGeneration;
          expectedMatchIds.clear();
          lastObserverVersion.clear();
          if (online) {
            try {
              const res = await apiClient.loginGuest();
              if (gen !== sessionGeneration) return { ok: false };
              await hydrateFromServerAuth(res.token, res.profile, gen, "onboard");
              return { ok: true };
            } catch {
              if (gen !== sessionGeneration) return { ok: false };
            }
          }
          set({ toastMessage: "无法连接道馆，请检查服务连接。" });
          return { ok: false };
        },

        completeOnboarding: async (nickname, avatar) => {
          const cleanNick = nickname.trim().slice(0, 24) || "道馆训练家";
          const { serverOnline, authToken } = get();
          if (serverOnline && authToken) {
            const gen = sessionGeneration;
            try {
              const updated = await apiClient.onboardingStep1({ nickname: cleanNick, avatar });
              if (!isSessionCurrent(gen, authToken)) return;
              set((state) => ({
                route: "home",
                account: applyServerProfileToAccount(updated, state.account, state.decks),
              }));
              return;
            } catch {
              if (!isSessionCurrent(gen, authToken)) return;
            }
          }

          set({ toastMessage: "未能保存训练家信息，请重试。" });
        },

        logout: () => {
          sessionGeneration += 1;
          leaveSpectateChannelIfActive();
          remoteClient.disconnect();
          setApiAuthToken(null);
          matchMetaCache.clear();
          deckIdAliasMap.clear();
          expectedMatchIds.clear();
          lastObserverVersion.clear();
          pendingChallengeTarget = null;
          const freshDecks = cloneInitialDecks();
          set({
            route: "login",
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
            friends: INITIAL_FRIENDS,
            friendRequests: INITIAL_REQUESTS,
            history: INITIAL_HISTORY,
          });
        },

        updateProfile: (patch) => {
          set((state) => ({
            account: { ...state.account, ...patch },
          }));
          const { serverOnline, authToken } = get();
          if (serverOnline && authToken) {
            const payload: Partial<Omit<TrainerProfile, "trainerId" | "guest">> = {};
            if (patch.nickname !== undefined) payload.nickname = patch.nickname;
            if (patch.avatar !== undefined) payload.avatar = patch.avatar;
            if (patch.defaultDeckId !== undefined) {
              payload.defaultDeckId = patch.defaultDeckId
                ? resolveRemoteDeckId(patch.defaultDeckId)
                : null;
            }
            enqueueProfileSync(() => apiClient.patchProfile(payload));
          }
        },

        updateCosmetics: (patch) => {
          set((state) => ({
            account: {
              ...state.account,
              cosmetics: { ...state.account.cosmetics, ...patch },
            },
          }));
          const { serverOnline, authToken, account } = get();
          if (serverOnline && authToken) {
            const cosmetics = { ...account.cosmetics };
            enqueueProfileSync(() => apiClient.patchProfile({ cosmetics }));
          }
        },

        updateSettings: (patch) => {
          set((state) => ({
            account: {
              ...state.account,
              settings: { ...state.account.settings, ...patch },
            },
          }));
          const { serverOnline, authToken, account } = get();
          if (serverOnline && authToken) {
            const serverSettings = toServerSettings(account.settings);
            enqueueProfileSync(() => apiClient.patchProfile({ settings: serverSettings }));
          }
        },

        setEditingDeckId: (editingDeckId) => set({ editingDeckId }),

        createDeck: (name, format, cards = []) => {
          const tempId = `deck-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
          const deck: UserDeck = {
            id: tempId,
            revision: 1,
            name: name.trim() || "新建卡组",
            format,
            accentHex: cards.length ? computeDeckAccent(cards, format) : "#2F80ED",
            cards: cards.map((c) => ({ ...c })),
            updatedAt: "刚刚",
          };
          set((state) => ({
            decks: [deck, ...state.decks],
            deckRevision: state.deckRevision + 1,
            editingDeckId: deck.id,
            account: {
              ...state.account,
              defaultDeckId: state.account.defaultDeckId || deck.id,
            },
          }));

          const { serverOnline, authToken } = get();
          if (serverOnline && authToken) {
            const gen = sessionGeneration;
            enqueueDeckSync(async () => {
              const created = await apiClient.createDeck({
                name: deck.name,
                format: deck.format,
                cards: deck.cards,
              });
              if (!isSessionCurrent(gen, authToken)) return;
              const realId = normalizeServerDeckId(created.id);
              deckIdAliasMap.set(tempId, realId);
              let syncDefaultDeck = false;
              set((state) => {
                const promoteDefault =
                  state.account.defaultDeckId === tempId || !state.account.defaultDeckId;
                if (promoteDefault) syncDefaultDeck = true;
                return {
                  deckRevision: state.deckRevision + 1,
                  decks: state.decks.map((d) =>
                    d.id === tempId ? { ...d, id: realId, updatedAt: "已同步" } : d,
                  ),
                  editingDeckId: state.editingDeckId === tempId ? realId : state.editingDeckId,
                  account: {
                    ...state.account,
                    defaultDeckId: promoteDefault ? realId : state.account.defaultDeckId,
                  },
                };
              });
              if (syncDefaultDeck) {
                enqueueProfileSync(() => apiClient.patchProfile({ defaultDeckId: realId }));
              }
            });
          }

          return deck;
        },

        updateDeck: (deckId, patch) => {
          const previous = get().decks.find((d) => d.id === deckId);
          if (!previous) return;
          const expectedRevision = previous.revision;
          const persisted =
            patch.name !== undefined || patch.format !== undefined || patch.cards !== undefined;
          set((state) => ({
            deckRevision: state.deckRevision + 1,
            decks: state.decks.map((d) => {
              if (d.id !== deckId) return d;
              const nextCards = patch.cards ? patch.cards.map((c) => ({ ...c })) : d.cards;
              return {
                ...d,
                ...patch,
                revision: persisted ? expectedRevision + 1 : expectedRevision,
                cards: nextCards,
                accentHex:
                  patch.accentHex ??
                  (patch.cards || patch.format
                    ? computeDeckAccent(nextCards, patch.format ?? d.format)
                    : d.accentHex),
                updatedAt: "刚刚",
              };
            }),
          }));

          const { serverOnline, authToken } = get();
          if (serverOnline && authToken) {
            enqueueDeckSync(async () => {
              const targetId = resolveRemoteDeckId(deckId);
              const payload: Partial<{ name: string; format: Format; cards: DeckCardEntry[] }> = {};
              if (patch.name !== undefined) payload.name = patch.name;
              if (patch.format !== undefined) payload.format = patch.format;
              if (patch.cards !== undefined) payload.cards = patch.cards;
              if (Object.keys(payload).length > 0) {
                await apiClient.updateDeck(targetId, { ...payload, expectedRevision });
              }
            });
          }
        },

        duplicateDeck: (deckId) => {
          const src = get().decks.find((d) => d.id === deckId);
          if (!src) return null;
          return get().createDeck(`${src.name} (副本)`, src.format, src.cards);
        },

        deleteDeck: (deckId) => {
          set((state) => {
            if (!state.decks.some((d) => d.id === deckId)) return state;
            const next = state.decks.filter((d) => d.id !== deckId);
            const fallbackId = next[0]?.id ?? "";
            return {
              decks: next,
              deckRevision: state.deckRevision + 1,
              editingDeckId: state.editingDeckId === deckId ? fallbackId : state.editingDeckId,
              account: {
                ...state.account,
                defaultDeckId:
                  state.account.defaultDeckId === deckId ? fallbackId : state.account.defaultDeckId,
              },
            };
          });

          const { serverOnline, authToken } = get();
          if (serverOnline && authToken) {
            enqueueDeckSync(async () => {
              await apiClient.deleteDeck(resolveRemoteDeckId(deckId));
            });
          }
        },

        addFriendById: (rawId) => {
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
          const gen = sessionGeneration;
          void apiClient
            .sendFriendRequest(normalized)
            .then(() => {
              if (!isSessionCurrent(gen, authToken)) return;
              set({ toastMessage: `已向 ${normalized} 发送好友申请` });
            })
            .catch((err: unknown) => {
              if (!isSessionCurrent(gen, authToken)) return;
              const msg =
                err instanceof ApiError && err.status === 409
                  ? "该训练家已在你的好友列表中"
                  : err instanceof ApiError && err.status === 404
                    ? `未找到训练家编号 ${normalized}`
                    : "发送好友申请失败";
              set({ toastMessage: msg });
            });
          return true;
        },

        respondFriendRequest: (id, accept) => {
          const { serverOnline, authToken } = get();
          if (!serverOnline || !authToken) {
            set({ toastMessage: "请先连接对战服务器。" });
            return;
          }
          const gen = sessionGeneration;
          void apiClient
            .respondFriendRequest(id, accept)
            .then(({ friend }) => {
              if (!isSessionCurrent(gen, authToken)) return;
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
              if (!isSessionCurrent(gen, authToken)) return;
              set({ toastMessage: "处理好友申请失败，请稍后重试" });
            });
        },

        shareDeckWithFriend: async (toTrainerId, deckId) => {
          const { serverOnline, authToken } = get();
          if (!serverOnline || !authToken) return false;
          try {
            await apiClient.shareDeck(toTrainerId, resolveRemoteDeckId(deckId));
            return true;
          } catch {
            return false;
          }
        },

        challengeFriend: async (friend, deckId, format) => {
          const { serverOnline, authToken, account } = get();
          if (!serverOnline || !authToken) {
            set({ toastMessage: "请先连接对战服务器。" });
            return false;
          }
          const deck = get().decks.find(
            (d) => d.id === deckId || d.id === resolveRemoteDeckId(deckId),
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
            (d) => d.id === deckId || d.id === resolveRemoteDeckId(deckId),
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
          leaveSpectateChannelIfActive();
          registerRemoteHandlersOnce();
          const connected = await remoteClient.ensureConnected(authToken);
          if (!connected) {
            set({ toastMessage: "实时连接未就绪，请稍后重试" });
            return false;
          }
          pendingChallengeTarget = {
            trainerId: friend.trainerId,
            nickname: friend.nickname,
            format,
          };
          set({ lobbyMode: "friend_room", route: "play", matchError: null });
          remoteClient.createRoom(
            resolveRemoteDeckId(deckId),
            format,
            account.settings.allowSpectate,
          );
          return true;
        },

        dismissInvite: () => set({ incomingInvite: null }),

        joinMatchmaking: async (deckId, format) => {
          const { serverOnline, authToken } = get();
          if (!serverOnline || !authToken) return false;
          const deck = get().decks.find(
            (d) => d.id === deckId || d.id === resolveRemoteDeckId(deckId),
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
            (d) => d.id === deckId || d.id === resolveRemoteDeckId(deckId),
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
          leaveSpectateChannelIfActive();
          registerRemoteHandlersOnce();
          const connected = await remoteClient.ensureConnected(authToken);
          if (!connected) {
            set({ matchError: "实时连接未就绪，请稍后重试" });
            return false;
          }
          set({ matchmakingActive: true, matchError: null });
          remoteClient.joinQueue(resolveRemoteDeckId(deckId), format);
          return true;
        },

        leaveMatchmaking: () => {
          remoteClient.leaveQueue();
          set({ matchmakingActive: false });
        },

        createFriendRoom: async (deckId, format, spectators) => {
          const { serverOnline, authToken } = get();
          if (!serverOnline || !authToken) return false;
          const deck = get().decks.find(
            (d) => d.id === deckId || d.id === resolveRemoteDeckId(deckId),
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
            (d) => d.id === deckId || d.id === resolveRemoteDeckId(deckId),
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
          leaveSpectateChannelIfActive();
          registerRemoteHandlersOnce();
          const connected = await remoteClient.ensureConnected(authToken);
          if (!connected) {
            set({ matchError: "实时连接未就绪，请稍后重试" });
            return false;
          }
          set({ matchError: null });
          remoteClient.createRoom(resolveRemoteDeckId(deckId), format, spectators);
          return true;
        },

        joinFriendRoom: async (roomCode, deckId, format) => {
          const normalized = roomCode.trim();
          if (!/^\d{3}-\d{3}$/.test(normalized)) {
            set({ matchError: "请输入有效的 6 位房号（格式如 482-915）" });
            return false;
          }
          const { serverOnline, authToken } = get();
          if (!serverOnline || !authToken) return false;
          const deck = get().decks.find(
            (d) => d.id === deckId || d.id === resolveRemoteDeckId(deckId),
          );
          const requestedFormat =
            format ??
            (get().incomingInvite?.roomCode === normalized
              ? get().incomingInvite?.format
              : undefined) ??
            deck?.format;
          const loaded =
            deck &&
            deck.format === requestedFormat &&
            (await ensurePrintFaces(deck.format, deckPrintIds(deck.cards)).then(
              () => true,
              () => false,
            ));
          if (get().authToken !== authToken) return false;
          const latest = get().decks.find(
            (d) => d.id === deckId || d.id === resolveRemoteDeckId(deckId),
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
          leaveSpectateChannelIfActive();
          registerRemoteHandlersOnce();
          const connected = await remoteClient.ensureConnected(authToken);
          if (!connected) {
            set({ matchError: "实时连接未就绪，请稍后重试" });
            return false;
          }
          set({ matchError: null, incomingInvite: null });
          remoteClient.joinRoom(normalized, resolveRemoteDeckId(deckId));
          return true;
        },

        leaveFriendRoom: (roomCode) => {
          pendingChallengeTarget = null;
          remoteClient.leaveRoom(roomCode);
          set({ activeRoom: null });
        },

        setFriendRoomReady: (roomCode, ready) => {
          remoteClient.setRoomReady(roomCode, ready);
        },

        spectateFriendRoom: async (roomCode) => {
          const normalized = roomCode.trim();
          if (!/^\d{3}-\d{3}$/.test(normalized)) {
            set({ matchError: "请输入有效的 6 位房号（格式如 482-915）" });
            return false;
          }
          const { serverOnline, authToken } = get();
          if (!serverOnline || !authToken) {
            set({ matchError: "请先连接对战服务器。" });
            return false;
          }
          leaveSpectateChannelIfActive();
          registerRemoteHandlersOnce();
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
        },

        exitSpectate: () => {
          leaveSpectateChannelIfActive();
          remoteClient.setReconnectContext({ matchId: null, spectateRoomCode: null });
          set({
            activeMatch: null,
            spectatingMatchId: null,
            spectatingRoomCode: null,
            pausedReason: null,
            matchError: null,
            route: "play",
          });
        },

        startMatch: (params) => {
          const state = get();
          const { mode, format, deckAId, deckBId, aiDifficulty = "tactical" } = params;
          if (!state.authToken || !state.serverOnline) {
            set({ toastMessage: "请先连接对战服务器。" });
            return false;
          }
          if (starting || state.commandPending) return false;

          const resolvedDeckAId = resolveRemoteDeckId(deckAId);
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

          const resolvedDeckBId = resolveRemoteDeckId(deckBId);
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
          leaveSpectateChannelIfActive();
          starting = true;
          const token = state.authToken,
            gen = sessionGeneration,
            requestId = createRequestId();
          const generation = deckGeneration;
          registerRemoteHandlersOnce();
          set({ pendingMatchRequest: null, matchError: null, pausedReason: null });
          void (async () => {
            try {
              await deckSyncQueue;
              if (!isSessionCurrent(gen, token) || generation !== deckGeneration) return;
              await remoteClient.ensureConnected(token);
              if (!isSessionCurrent(gen, token)) return;
              const A = { deckId: resolveRemoteDeckId(deckA.id), revision: deckA.revision };
              const B = { deckId: resolveRemoteDeckId(deckB.id), revision: deckB.revision };
              const res = await retryLostResponse(() =>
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
              if (!isSessionCurrent(gen, token)) return;
              expectedMatchIds.add(res.matchId);
              applyRemoteBattleView(res.envelope, res.matchMeta, undefined, res.faces);
              if (mode !== "solo_mirror") remoteClient.joinBattle(res.matchId);
            } catch (error) {
              if (!isSessionCurrent(gen, token)) return;
              if (error instanceof ApiError && error.status === 409) await get().refreshDecks();
              const message = "开局失败，请检查卡组版本、可用组合和网络连接。";
              set({ matchError: message, toastMessage: message });
            } finally {
              starting = false;
            }
          })();
          return true;
        },

        confirmReplaceMatch: () => {
          const { pendingMatchRequest: pending, activeMatch: cur, authToken } = get();
          if (!pending || starting) return;
          set({ pendingMatchRequest: null });
          if (!cur || cur.ended || cur.isSpectator) {
            get().startMatch(pending);
            return;
          }
          // Keep the old match recoverable until its concession is acknowledged.
          const gen = sessionGeneration;
          const seat = cur.mode === "solo_mirror" ? cur.activeSeat : undefined;
          starting = true;
          void apiClient
            .concedeMatch(cur.matchId, seat)
            .then(({ result, faces }) => {
              starting = false;
              if (!isSessionCurrent(gen, authToken) || get().activeMatch?.matchId !== cur.matchId)
                return;
              if (get().lastResult?.matchId !== result.matchId)
                applyRemoteBattleResult(result, faces);
              get().startMatch(pending);
            })
            .catch(() => {
              starting = false;
              const live = get().activeMatch;
              if (!isSessionCurrent(gen, authToken) || live?.matchId !== cur.matchId) return;
              set({
                toastMessage: "未能确认旧局已结束，请检查连接后重试。",
                ...(live.ended
                  ? {}
                  : { route: live.envelope.view.turn > 0 ? "battle" : "prematch" }),
              });
              void refreshBoard(cur.matchId, seat).catch(() => undefined);
            });
        },

        cancelReplaceMatch: () => set({ pendingMatchRequest: null }),

        setActiveSeat: (seat) => {
          const current = get().activeMatch;
          if (
            !current ||
            current.mode !== "solo_mirror" ||
            current.ended ||
            current.isSpectator ||
            get().commandPending
          )
            return;
          void refreshBoard(current.matchId, seat).catch(() =>
            set({ matchError: "切换座位失败，请重试。" }),
          );
        },

        dispatchBattleAction: async (seat, action) => {
          const current = get().activeMatch;
          if (!current || current.isSpectator || get().pausedReason) return false;
          const actionToken = current.envelope.actionToken;
          if (!actionToken) {
            set({ matchError: "当前回合令牌不可用，请等待行动窗口" });
            return false;
          }
          const cmd: ClientCommandEnvelope = {
            matchId: current.matchId,
            commandId: nextClientCommandId(`act-${seat}`),
            actionToken,
            payload: { type: "action", action },
          };

          return send(seat, cmd);
        },

        dispatchBattleDecision: async (seat, decision) => {
          const current = get().activeMatch;
          const prompt = current?.envelope.prompt;
          if (!current || current.isSpectator || get().pausedReason || !prompt) {
            set({ matchError: "当前没有需要确认的选择" });
            return false;
          }
          const cmd: ClientCommandEnvelope = {
            matchId: current.matchId,
            commandId: nextClientCommandId(`dec-${seat}`),
            expectedPromptGeneration: prompt.generation,
            payload: { type: "decision", decision },
          };

          return send(seat, cmd);
        },

        concedeMatch: () => {
          const current = get().activeMatch;
          if (!current || current.isSpectator || current.ended) return;
          const gen = sessionGeneration,
            tok = get().authToken;
          const seat = current.mode === "solo_mirror" ? current.activeSeat : undefined;
          void apiClient
            .concedeMatch(current.matchId, seat)
            .then(({ result, faces }) => {
              if (isSessionCurrent(gen, tok) && get().lastResult?.matchId !== result.matchId)
                applyRemoteBattleResult(result, faces);
            })
            .catch(() => {
              if (isSessionCurrent(gen, tok))
                void refreshBoard(current.matchId, seat).catch(() =>
                  set({ matchError: "未能确认投降，请检查连接。" }),
                );
            });
        },

        clearActiveMatch: () => {
          leaveSpectateChannelIfActive();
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
        },
      };
    },
    {
      name: "open-poke-dojo-client-" + catalog.catalogNamespace,
      partialize: (state) => ({
        authToken: state.authToken,
        onlineMatchId: state.onlineMatchId,
        account: state.account,
        soloAutoSwitch: state.soloAutoSwitch,
        battleAskAttack: state.battleAskAttack,
        battleAimLine: state.battleAimLine,
        battleSidebarCollapsed: state.battleSidebarCollapsed,
        contentVersion: catalog.contentVersion,
      }),
      merge: (persistedState, currentState) => {
        const clean = sanitizePersistedSlice(persistedState);
        if (!clean.authToken) {
          return {
            ...currentState,
            soloAutoSwitch: clean.soloAutoSwitch,
            battleAskAttack: clean.battleAskAttack,
            battleAimLine: clean.battleAimLine,
            battleSidebarCollapsed: clean.battleSidebarCollapsed,
          };
        }
        const restoredRoute: AppRoute = clean.account.loggedIn
          ? clean.account.onboarded
            ? "home"
            : "onboard"
          : "login";
        return {
          ...currentState,
          ...clean,
          route: restoredRoute,
        };
      },
    },
  ),
);
