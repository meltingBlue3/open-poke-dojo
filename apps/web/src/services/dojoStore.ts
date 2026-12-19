import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Action, Decision, SeatId } from "@open-poke-dojo/engine";
import {
  validDraft,
  type CardCatalogEntry,
  type DeckCardEntry,
  type Format,
} from "@open-poke-dojo/cards";
import { CARD_CATALOG, PRESET_DECKS } from "@open-poke-dojo/cards/verification";
import type {
  BattleViewEnvelope,
  ClientCommandEnvelope,
  DeckRecord,
  MatchMode,
  MatchResultSummary,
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
  type CardBackId,
  type CoinId,
  type PlaymatId,
} from "@open-poke-dojo/ui";
import { dojoTransport } from "./transport";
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
  type BattleLogEntry,
  type ClientMatchResultSummary,
  type LocalMatchSnapshot,
} from "../engine/localMatch";
import { checkDeckLegality, formatLabel } from "../utils/deckHelpers";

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
  id: string;
  dateLabel: string;
  mode: MatchMode;
  format: Format;
  myDeckName: string;
  opponentName: string;
  opponentDeckName: string;
  result: "win" | "loss" | "draw";
  /** Aligned to viewer perspective: A = viewer, B = opponent */
  prizeScore: { A: number; B: number };
  stats: {
    totalDamage: number;
    knockouts: number;
    supportersPlayed: number;
    evolutions: number;
  };
  keyCardPrintIds: number[];
  turnHighlights: { turn: number; actor: string; summary: string }[];
  isRemote?: boolean;
}

export interface StartMatchParams {
  mode: MatchMode;
  format: Format;
  deckAId: string;
  deckBId?: string;
  aiDifficulty?: Difficulty;
  opponentName?: string;
  seed?: number;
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
  defaultDeckId: PRESET_DECKS[0]!.id,
  cosmetics: DEFAULT_COSMETICS,
  settings: DEFAULT_SETTINGS,
};

export const INITIAL_DECKS: UserDeck[] = PRESET_DECKS.map((deck) => ({
  id: deck.id,
  name: deck.name,
  format: deck.format,
  accentHex: deck.accentHex,
  cards: deck.cards.map((c) => ({ ...c })),
  updatedAt: "2026-12-16",
}));

const INITIAL_FRIENDS: FriendItem[] = [
  {
    trainerId: "#OPD-7K2M",
    nickname: "阿澄",
    avatar: "psychic",
    status: "online",
    favoriteDeckName: "沙奈朵 ex 精神拥抱",
    favoriteCardPrints: [12713, 31029, 32004],
  },
  {
    trainerId: "#OPD-4N9Q",
    nickname: "铁壁训练家",
    avatar: "lightning",
    status: "in_match",
    favoriteDeckName: "铁荆棘 ex 未来压制",
    favoriteCardPrints: [16257, 30009, 11000],
  },
  {
    trainerId: "#OPD-8W5R",
    nickname: "赤炎林",
    avatar: "fire",
    status: "online",
    favoriteDeckName: "喷火龙 ex 烈炎强攻",
    favoriteCardPrints: [32003, 32002, 32001],
  },
  {
    trainerId: "#OPD-2P6X",
    nickname: "多边研究所",
    avatar: "dark",
    status: "offline",
    favoriteDeckName: "多边兽乙型 · 逆转奇袭",
    favoriteCardPrints: [212, 30007, 30006],
  },
];

const INITIAL_REQUESTS: FriendRequestItem[] = [
  {
    id: "req-1",
    fromTrainerId: "#OPD-9H3V",
    fromNickname: "晴空道馆学徒",
    avatar: "water",
    note: "刚打完练习局，加个好友一起测喷火龙内战",
    status: "pending",
  },
];

const INITIAL_HISTORY: MatchHistoryRecord[] = [
  {
    id: "hist-1",
    dateLabel: "今天 14:20",
    mode: "solo_mirror",
    format: "standard",
    myDeckName: "喷火龙 ex 烈炎强攻",
    opponentName: "对手 B（双边试牌）",
    opponentDeckName: "沙奈朵 ex 精神拥抱",
    result: "win",
    prizeScore: { A: 6, B: 4 },
    stats: { totalDamage: 720, knockouts: 4, supportersPlayed: 5, evolutions: 4 },
    keyCardPrintIds: [32003, 30008, 31031],
    turnHighlights: [
      { turn: 1, actor: "我方 A", summary: "巢穴球铺出小火龙并完成首回合附能" },
      { turn: 2, actor: "对手 B", summary: "博士的研究刷新手牌，备战区展开双拉鲁拉丝" },
      { turn: 3, actor: "我方 A", summary: "神奇糖果直接进化喷火龙ex，打出烈炎强攻 180 伤害" },
      { turn: 5, actor: "我方 A", summary: "老大的指令抓出备战沙奈朵ex，收下最后 2 张奖赏卡" },
    ],
  },
  {
    id: "hist-2",
    dateLabel: "昨天 21:05",
    mode: "ai_practice",
    format: "standard",
    myDeckName: "沙奈朵 ex 精神拥抱",
    opponentName: "道馆 AI（战术）",
    opponentDeckName: "铁荆棘 ex 未来压制",
    result: "win",
    prizeScore: { A: 6, B: 3 },
    stats: { totalDamage: 570, knockouts: 3, supportersPlayed: 4, evolutions: 3 },
    keyCardPrintIds: [12713, 31029, 881],
    turnHighlights: [
      { turn: 1, actor: "我方 A", summary: "高级球弃掉超能量检索奇鲁莉安，为后续充能铺路" },
      { turn: 3, actor: "我方 A", summary: "进化沙奈朵ex，精神拥抱完成充能并反击" },
      { turn: 6, actor: "我方 A", summary: "奇迹之力连击收下最后奖赏卡" },
    ],
  },
  {
    id: "hist-3",
    dateLabel: "3 天前",
    mode: "online_matchmaking",
    format: "standard",
    myDeckName: "铁荆棘 ex 未来压制",
    opponentName: "阿澄",
    opponentDeckName: "喷火龙 ex 烈炎强攻",
    result: "loss",
    prizeScore: { A: 4, B: 6 },
    stats: { totalDamage: 420, knockouts: 3, supportersPlayed: 3, evolutions: 1 },
    keyCardPrintIds: [16257, 11005, 9001],
    turnHighlights: [
      { turn: 1, actor: "我方 A", summary: "铁荆棘ex 站前排压制规则栏特性，拖慢对方节奏" },
      { turn: 4, actor: "阿澄", summary: "对手利用老大的指令绕开前排，连拿关键奖赏卡" },
    ],
  },
];

function cloneInitialDecks(): UserDeck[] {
  return INITIAL_DECKS.map((d) => ({ ...d, cards: d.cards.map((c) => ({ ...c })) }));
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

const VALID_AVATARS = new Set<string>(AVATAR_OPTIONS.map((a) => a.id));
const VALID_CARD_BACKS = new Set<string>(CARD_BACK_OPTIONS.map((c) => c.id));
const VALID_PLAYMATS = new Set<string>(PLAYMAT_OPTIONS.map((p) => p.id));
const VALID_COINS = new Set<string>(COIN_OPTIONS.map((c) => c.id));
const PRESET_DECK_IDS = PRESET_DECKS.map((d) => d.id);
const STARTER_ONBOARD_IDS = new Set([
  "deck-charizard-ex",
  "deck-gardevoir-ex",
  "deck-iron-thorns-ex",
]);

const PAUSED_RULING_MESSAGE = "触发待裁定规则，对局已安全暂停在最后一次已提交状态（不会判负）。";

export function normalizeServerDeckId(id: string): string {
  for (const pid of PRESET_DECK_IDS) {
    if (id === pid || id.endsWith(`-${pid}`)) {
      return pid;
    }
  }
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
  const preset = PRESET_DECKS.find((p) => p.id === normId);
  return {
    id: normId,
    name: record.name,
    format: record.format,
    accentHex: preset?.accentHex ?? computeDeckAccent(record.cards),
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
    favoriteCardPrints: [32003, 12713, 16257],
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

export function formatReplayTimelineHighlights(
  timeline: ReplayTurnSummary[],
  seatAName: string,
  seatBName: string,
): { turn: number; actor: string; summary: string }[] {
  const seatLabel = (s: SeatId) => (s === "A" ? seatAName : seatBName);
  const out: { turn: number; actor: string; summary: string }[] = [];
  for (const turnItem of timeline) {
    for (const ev of turnItem.events) {
      out.push({
        turn: Math.max(1, turnItem.turn),
        actor: seatLabel(ev.seat),
        summary: formatProjectedEvent(ev, seatLabel),
      });
    }
  }
  return out;
}

function mapServerHistoryItem(item: ServerHistoryItem): MatchHistoryRecord {
  const mySeat: SeatId = item.seat ?? "A";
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
    prizeScore: alignedPrizeScore,
    stats: item.result.stats,
    keyCardPrintIds: item.result.keyCardPrintIds,
    turnHighlights: formatReplayTimelineHighlights(
      item.result.timeline,
      item.seatAName,
      item.seatBName,
    ),
    isRemote: true,
  };
}

function collectObservedKeyPrints(envelope: BattleViewEnvelope | null): number[] {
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
    if (CARD_CATALOG[pid] && !unique.includes(pid)) {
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
): BattleLogEntry[] {
  const seatLabel = (s: SeatId) => (s === "A" ? seatAName : seatBName);
  const logs: BattleLogEntry[] = [
    {
      id: "log-start",
      turn: 0,
      seat: "system",
      text: `在线对局：${seatAName} vs ${seatBName}`,
    },
  ];
  envelope.recentEvents.forEach((ev, idx) => {
    logs.push({
      id: `log-ev-${idx + 1}`,
      turn: Math.max(0, envelope.view.turn),
      seat: ev.seat,
      text: formatProjectedEvent(ev, seatLabel),
    });
  });
  return logs;
}

function buildRemoteSnapshot(
  envelope: BattleViewEnvelope,
  meta: ServerMatchMeta | null,
  prev: LocalMatchSnapshot | null,
  roomCodeFallback: string | null,
): LocalMatchSnapshot {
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
    otherSeatPending: false,
    logs: buildRemoteLogs(envelope, seatAName, seatBName),
    ended: Boolean(envelope.view.result || envelope.view.window === "ended"),
    concededBy: null,
    aiError: null,
    isRemote: true,
    isSpectator,
    roomCode,
  };
}

export function computeDeckAccent(cards: DeckCardEntry[]): string {
  const counts = new Map<string, number>();
  for (const entry of cards) {
    const meta = CARD_CATALOG[entry.printId];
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
      const rawCards = Array.isArray(item.cards)
        ? item.cards.flatMap((c): DeckCardEntry[] => {
            if (
              !isRecord(c) ||
              typeof c.printId !== "number" ||
              typeof c.count !== "number" ||
              !Number.isSafeInteger(c.printId) ||
              !Number.isSafeInteger(c.count) ||
              c.count < 1 ||
              !CARD_CATALOG[c.printId]
            ) {
              return [];
            }
            return [{ printId: c.printId, count: c.count }];
          })
        : [];
      const safeCards = validDraft(rawCards) ? rawCards : [];
      const format: Format = item.format === "expanded" ? "expanded" : "standard";
      return [
        {
          id: item.id,
          name:
            typeof item.name === "string" && item.name.trim()
              ? item.name.slice(0, 64)
              : "未命名卡组",
          format,
          accentHex:
            typeof item.accentHex === "string" && /^#[0-9a-fA-F]{6}$/.test(item.accentHex)
              ? item.accentHex
              : computeDeckAccent(safeCards),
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
  const history = Array.isArray(obj.history)
    ? (obj.history as MatchHistoryRecord[])
    : INITIAL_HISTORY;

  return {
    authToken,
    onlineMatchId,
    account,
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
  zoomCard: CardCatalogEntry | null;
  toastMessage: string | null;

  // Active match replacement confirmation prompt
  pendingMatchRequest: StartMatchParams | null;

  // Live match runtime (strictly observer-scoped; never persisted)
  activeMatch: LocalMatchSnapshot | null;
  lastResult: ClientMatchResultSummary | null;
  lastResultRole: ResultViewerRole;
  lastMatchLogs: BattleLogEntry[];
  matchError: string | null;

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
  setZoomCard: (card: CardCatalogEntry | null) => void;
  showToast: (msg: string) => void;
  clearToast: () => void;

  // Auth & onboarding
  loginWithAccount: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  registerAccount: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  loginAsGuest: () => Promise<{ ok: boolean; error?: string }>;
  completeOnboarding: (nickname: string, avatar: AvatarAttribute, deckId: string) => Promise<void>;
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
  restoreStarterDecks: () => void;

  // Social & Friend Challenge
  addFriendById: (trainerId: string) => boolean;
  respondFriendRequest: (id: string, accept: boolean) => void;
  shareDeckWithFriend: (toTrainerId: string, deckId: string) => Promise<boolean>;
  challengeFriend: (friend: FriendItem, deckId: string, format: Format) => Promise<boolean>;
  triggerDemoInvite: (friend?: FriendItem) => void;
  dismissInvite: () => void;

  // Online Matchmaking, Friend Rooms & Spectating
  joinMatchmaking: (deckId: string, format: Format) => Promise<boolean>;
  leaveMatchmaking: () => void;
  createFriendRoom: (deckId: string, format: Format, spectators: boolean) => Promise<boolean>;
  joinFriendRoom: (roomCode: string, deckId: string) => Promise<boolean>;
  leaveFriendRoom: (roomCode: string) => void;
  setFriendRoomReady: (roomCode: string, ready: boolean) => void;
  spectateFriendRoom: (roomCode: string) => Promise<boolean>;
  exitSpectate: () => void;

  // Battle runtime actions
  startMatch: (params: StartMatchParams, options?: { forceReplace?: boolean }) => boolean;
  confirmReplaceMatch: () => void;
  cancelReplaceMatch: () => void;
  setActiveSeat: (seat: SeatId) => void;
  dispatchBattleAction: (seat: SeatId, action: Action) => Promise<boolean>;
  dispatchBattleDecision: (seat: SeatId, decision: Decision) => Promise<boolean>;
  stepAiTurn: () => Promise<boolean>;
  retryAiTurn: () => void;
  concedeMatch: () => void;
  finishMatchToResult: () => void;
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
    : (decks[0]?.id ?? prev.defaultDeckId);
  return {
    loggedIn: true,
    onboarded: profile.onboarded ?? Boolean(profile.defaultDeckId),
    guest: profile.guest,
    trainerId: profile.trainerId,
    nickname: profile.nickname,
    avatar: VALID_AVATARS.has(profile.avatar) ? profile.avatar : prev.avatar,
    defaultDeckId: normalizedDefault,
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

      const enqueueDeckSync = (fn: () => Promise<unknown>): void => {
        const gen = sessionGeneration;
        const token = get().authToken;
        deckSyncQueue = deckSyncQueue
          .then(async () => {
            if (!isSessionCurrent(gen, token)) return;
            await fn();
          })
          .catch(() => undefined);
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
        metaOverride?: ServerMatchMeta | null,
        forceRoute?: AppRoute,
      ): void => {
        const state = get();
        const isSpectator = envelope.observerRole.role !== "player";

        if (!isAuthorizedMatch(envelope.matchId, isSpectator)) {
          return;
        }

        const prevObs = lastObserverVersion.get(envelope.matchId) ?? -1;
        if (envelope.observerVersion < prevObs) {
          return;
        }
        lastObserverVersion.set(envelope.matchId, envelope.observerVersion);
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
            matchId: snapshot.ended ? null : envelope.matchId,
            spectateRoomCode: null,
          });
        }
      };

      const applyRemoteBattleResult = (summary: MatchResultSummary): void => {
        const state = get();
        const current = state.activeMatch;
        const matchesActivePlayer =
          state.onlineMatchId === summary.matchId ||
          (Boolean(current?.isRemote) &&
            !current?.isSpectator &&
            current?.matchId === summary.matchId);
        const matchesSpectator =
          state.spectatingMatchId === summary.matchId ||
          (Boolean(current?.isRemote) &&
            Boolean(current?.isSpectator) &&
            current?.matchId === summary.matchId);

        if (!matchesActivePlayer && !matchesSpectator) {
          return;
        }

        expectedMatchIds.delete(summary.matchId);

        const cachedMeta = matchMetaCache.get(summary.matchId);
        const seatAName = cachedMeta?.seatAName ?? current?.seatAName ?? "训练家 A";
        const seatBName = cachedMeta?.seatBName ?? current?.seatBName ?? "训练家 B";
        const keyCardPrintIds =
          summary.keyCardPrintIds.length > 0
            ? summary.keyCardPrintIds
            : collectObservedKeyPrints(current?.envelope ?? null);

        const clientSummary: ClientMatchResultSummary = {
          ...summary,
          keyCardPrintIds,
        };

        const logs: BattleLogEntry[] = [
          {
            id: "log-start",
            turn: 0,
            seat: "system",
            text: `在线对局：${seatAName} vs ${seatBName}`,
          },
          ...formatReplayTimelineHighlights(summary.timeline, seatAName, seatBName).map(
            (h, idx) => ({
              id: `res-ev-${idx + 1}`,
              turn: h.turn,
              seat: (h.actor === seatAName ? "A" : "B") as SeatId,
              text: h.summary,
            }),
          ),
        ];

        if (matchesSpectator) {
          leaveSpectateChannelIfActive();
          remoteClient.setReconnectContext({ matchId: null, spectateRoomCode: null });
          set({
            lastResult: clientSummary,
            lastResultRole: "spectator",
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

        const mySeat: SeatId =
          current?.envelope.observerRole.role === "player"
            ? current.envelope.observerRole.seat
            : (cachedMeta?.seat ?? "A");
        const oppName = mySeat === "A" ? seatBName : seatAName;
        const myName = mySeat === "A" ? seatAName : seatBName;
        const myDeckName =
          (mySeat === "A" ? cachedMeta?.seatADeckName : cachedMeta?.seatBDeckName) ??
          (mySeat === "A" ? current?.deckAName : current?.deckBName) ??
          myName;
        const oppDeckName =
          (mySeat === "A" ? cachedMeta?.seatBDeckName : cachedMeta?.seatADeckName) ??
          (mySeat === "A" ? current?.deckBName : current?.deckAName) ??
          oppName;

        const alignedPrizeScore =
          mySeat === "A"
            ? summary.prizeScore
            : { A: summary.prizeScore.B, B: summary.prizeScore.A };

        const record: MatchHistoryRecord = {
          id: summary.matchId,
          dateLabel: "刚刚",
          mode: cachedMeta?.mode ?? current?.mode ?? "online_matchmaking",
          format: cachedMeta?.format ?? current?.format ?? "standard",
          myDeckName,
          opponentName: oppName,
          opponentDeckName: oppDeckName,
          result: summary.winner === "draw" ? "draw" : summary.winner === mySeat ? "win" : "loss",
          prizeScore: alignedPrizeScore,
          stats: summary.stats,
          keyCardPrintIds,
          turnHighlights: formatReplayTimelineHighlights(summary.timeline, seatAName, seatBName),
          isRemote: true,
        };

        remoteClient.setReconnectContext({ matchId: null, spectateRoomCode: null });

        set((prev) => ({
          lastResult: clientSummary,
          lastResultRole: mySeat,
          lastMatchLogs: logs.length > 1 ? logs : (current?.logs ?? logs),
          onlineMatchId: null,
          activeRoom: null,
          pausedReason: null,
          matchError: null,
          activeMatch: current ? { ...current, ended: true } : null,
          history: [record, ...prev.history.filter((h) => h.id !== record.id)].slice(0, 30),
          route: "result",
        }));

        void get().refreshMatchHistory();
      };

      const registerRemoteHandlersOnce = () => {
        if (remoteHandlersRegistered) return;
        remoteHandlersRegistered = true;

        remoteClient.setHandlers({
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

          onBattleView: (envelope) => {
            applyRemoteBattleView(envelope);
          },

          onBattleResult: (summary) => {
            applyRemoteBattleResult(summary);
          },

          onBattleError: (payload) => {
            const state = get();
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
                (Boolean(state.activeMatch?.isRemote) &&
                  state.activeMatch?.matchId === payload.matchId);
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

        let decks: UserDeck[] = get().decks;
        try {
          const remoteDecks = await apiClient.listDecks();
          if (gen !== sessionGeneration) return false;
          if (remoteDecks.length > 0) {
            decks = remoteDecks.map(mapServerDeck);
          }
        } catch {
          if (gen !== sessionGeneration) return false;
        }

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
        editingDeckId: PRESET_DECKS[0]!.id,
        friends: INITIAL_FRIENDS,
        friendRequests: INITIAL_REQUESTS,
        incomingInvite: null,
        history: INITIAL_HISTORY,
        zoomCard: null,
        toastMessage: null,

        pendingMatchRequest: null,

        activeMatch: null,
        lastResult: null,
        lastResultRole: "A",
        lastMatchLogs: [],
        matchError: null,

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
              );

              if (viewRes.result) {
                applyRemoteBattleResult(viewRes.result);
              } else {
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
            if (remoteDecks.length > 0) {
              const mapped = remoteDecks.map(mapServerDeck);
              set((state) => ({
                decks: mapped,
                deckRevision: state.deckRevision + 1,
                editingDeckId: mapped.some((d) => d.id === state.editingDeckId)
                  ? state.editingDeckId
                  : (mapped[0]?.id ?? ""),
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
            set((state) => {
              const localOnly = state.history.filter(
                (h) => !h.isRemote && h.mode === "solo_mirror" && !h.id.startsWith("hist-"),
              );
              return { history: [...mapped, ...localOnly] };
            });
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
        setZoomCard: (zoomCard) => set({ zoomCard }),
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
              error: "无法连接对战服务器，请稍后重试或选择游客离线练习",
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
              error: "无法连接对战服务器，请稍后重试或选择游客离线练习",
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
              // Fall back to isolated offline guest practice if server rejects
            }
          }

          setApiAuthToken(null);
          remoteClient.disconnect();
          const freshDecks = cloneInitialDecks();
          set({
            route: "onboard",
            authToken: null,
            onlineMatchId: null,
            activeRoom: null,
            activeMatch: null,
            lastResult: null,
            lastMatchLogs: [],
            decks: freshDecks,
            editingDeckId: freshDecks[0]!.id,
            friends: INITIAL_FRIENDS,
            friendRequests: INITIAL_REQUESTS,
            history: INITIAL_HISTORY,
            account: {
              ...DEFAULT_ACCOUNT,
              loggedIn: true,
              onboarded: false,
              guest: true,
              nickname: "游客训练家",
            },
          });
          return { ok: true };
        },

        completeOnboarding: async (nickname, avatar, deckId) => {
          const cleanNick = nickname.trim().slice(0, 24) || "道馆训练家";
          const starterDeckId = (STARTER_ONBOARD_IDS.has(deckId) ? deckId : "deck-charizard-ex") as
            "deck-charizard-ex" | "deck-gardevoir-ex" | "deck-iron-thorns-ex";

          const { serverOnline, authToken } = get();
          if (serverOnline && authToken) {
            const gen = sessionGeneration;
            try {
              await apiClient.onboardingStep1({ nickname: cleanNick, avatar });
              if (!isSessionCurrent(gen, authToken)) return;
              const updated = await apiClient.onboardingStep2({ deckId: starterDeckId });
              if (!isSessionCurrent(gen, authToken)) return;
              set((state) => ({
                route: "home",
                account: applyServerProfileToAccount(updated, state.account, state.decks),
              }));
              void get().refreshDecks();
              return;
            } catch {
              if (!isSessionCurrent(gen, authToken)) return;
            }
          }

          set((state) => ({
            route: "home",
            account: {
              ...state.account,
              loggedIn: true,
              onboarded: true,
              nickname: cleanNick,
              avatar,
              defaultDeckId: deckId,
            },
          }));
        },

        logout: () => {
          sessionGeneration += 1;
          leaveSpectateChannelIfActive();
          dojoTransport.clear();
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
            lastResultRole: "A",
            lastMatchLogs: [],
            matchError: null,
            account: { ...DEFAULT_ACCOUNT },
            decks: freshDecks,
            deckRevision: 1,
            editingDeckId: freshDecks[0]!.id,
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
              payload.defaultDeckId = resolveRemoteDeckId(patch.defaultDeckId);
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
            name: name.trim() || "新建卡组",
            format,
            accentHex: cards.length ? computeDeckAccent(cards) : "#2F80ED",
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
              set((state) => ({
                decks: state.decks.map((d) =>
                  d.id === tempId ? { ...d, id: realId, updatedAt: "已同步" } : d,
                ),
                editingDeckId: state.editingDeckId === tempId ? realId : state.editingDeckId,
                account: {
                  ...state.account,
                  defaultDeckId:
                    state.account.defaultDeckId === tempId ? realId : state.account.defaultDeckId,
                },
              }));
            });
          }

          return deck;
        },

        updateDeck: (deckId, patch) => {
          set((state) => ({
            deckRevision: state.deckRevision + 1,
            decks: state.decks.map((d) => {
              if (d.id !== deckId) return d;
              const nextCards = patch.cards ? patch.cards.map((c) => ({ ...c })) : d.cards;
              return {
                ...d,
                ...patch,
                cards: nextCards,
                accentHex:
                  patch.accentHex ?? (patch.cards ? computeDeckAccent(nextCards) : d.accentHex),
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
                await apiClient.updateDeck(targetId, payload);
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
            if (state.decks.length <= 1) return state;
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

        restoreStarterDecks: () =>
          set((state) => {
            const fresh = cloneInitialDecks();
            return {
              decks: fresh,
              deckRevision: state.deckRevision + 1,
              editingDeckId: fresh[0]!.id,
              account: { ...state.account, defaultDeckId: fresh[0]!.id },
              toastMessage: "已恢复 4 套默认预组卡组",
            };
          }),

        addFriendById: (rawId) => {
          const normalized = rawId.trim().toUpperCase().startsWith("#OPD-")
            ? rawId.trim().toUpperCase()
            : `#OPD-${rawId
                .trim()
                .toUpperCase()
                .replace(/^#?OPD-?/, "")}`;
          if (!/^#OPD-[A-Z0-9]{4}$/.test(normalized)) return false;

          const { serverOnline, authToken } = get();
          if (serverOnline && authToken) {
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
          }

          const exists = get().friends.some((f) => f.trainerId === normalized);
          if (exists) return false;
          const nextFriend: FriendItem = {
            trainerId: normalized,
            nickname: `训练家 ${normalized.slice(-4)}`,
            avatar: "grass",
            status: "online",
            favoriteDeckName: "喷火龙 ex 烈炎强攻",
            favoriteCardPrints: [32003, 32001, 881],
          };
          set((state) => ({
            friends: [nextFriend, ...state.friends],
            toastMessage: `已添加好友 ${nextFriend.nickname} (${normalized})`,
          }));
          return true;
        },

        respondFriendRequest: (id, accept) => {
          const { serverOnline, authToken } = get();
          if (serverOnline && authToken) {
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
            return;
          }

          set((state) => {
            const req = state.friendRequests.find((r) => r.id === id);
            if (!req) return state;
            const nextFriends = accept
              ? [
                  {
                    trainerId: req.fromTrainerId,
                    nickname: req.fromNickname,
                    avatar: req.avatar,
                    status: "online" as const,
                    favoriteDeckName: "沙奈朵 ex 精神拥抱",
                    favoriteCardPrints: [12713, 31029, 32004],
                  },
                  ...state.friends,
                ]
              : state.friends;
            return {
              friends: nextFriends,
              friendRequests: state.friendRequests.map((r) =>
                r.id === id ? { ...r, status: accept ? "accepted" : "declined" } : r,
              ),
              toastMessage: accept
                ? `已通过 ${req.fromNickname} 的好友申请`
                : `已忽略 ${req.fromNickname} 的好友申请`,
            };
          });
        },

        shareDeckWithFriend: async (toTrainerId, deckId) => {
          const { serverOnline, authToken } = get();
          if (serverOnline && authToken) {
            try {
              await apiClient.shareDeck(toTrainerId, resolveRemoteDeckId(deckId));
              return true;
            } catch {
              return false;
            }
          }
          return true;
        },

        challengeFriend: async (friend, deckId, format) => {
          const { serverOnline, authToken, account, decks } = get();
          if (serverOnline && authToken) {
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
          }

          const rivalDeck = decks.find((d) => d.name === friend.favoriteDeckName);
          return get().startMatch({
            mode: "friend_room",
            format,
            deckAId: deckId,
            ...(rivalDeck ? { deckBId: rivalDeck.id } : {}),
            opponentName: `${friend.nickname}（离线练习）`,
          });
        },

        triggerDemoInvite: (friend) => {
          const target = friend ?? get().friends[0];
          if (!target) return;
          set({
            incomingInvite: {
              id: `inv-${Date.now()}`,
              fromTrainerId: target.trainerId,
              fromNickname: target.nickname,
              avatar: target.avatar,
              deckName: target.favoriteDeckName,
              format: "standard",
              roomCode: "482-915",
              expiresInSec: 30,
            },
          });
        },

        dismissInvite: () => set({ incomingInvite: null }),

        joinMatchmaking: async (deckId, format) => {
          const { serverOnline, authToken } = get();
          if (!serverOnline || !authToken) return false;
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

        joinFriendRoom: async (roomCode, deckId) => {
          const normalized = roomCode.trim();
          if (!/^\d{3}-\d{3}$/.test(normalized)) {
            set({ matchError: "请输入有效的 6 位房号（格式如 482-915）" });
            return false;
          }
          const { serverOnline, authToken } = get();
          if (!serverOnline || !authToken) return false;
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
            set({ matchError: "离线模式下无法进入实时观战" });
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

        startMatch: (params, options) => {
          const state = get();
          const {
            mode,
            format,
            deckAId,
            deckBId,
            aiDifficulty = "tactical",
            opponentName,
            seed,
          } = params;

          // Guard unfinished active match unless user explicitly confirmed replacement.
          if (
            !options?.forceReplace &&
            state.activeMatch !== null &&
            !state.activeMatch.ended &&
            state.activeMatch.concededBy === null &&
            !state.activeMatch.isSpectator
          ) {
            set({ pendingMatchRequest: params });
            return false;
          }

          leaveSpectateChannelIfActive();

          const deckA = state.decks.find((d) => d.id === deckAId);
          if (!deckA) {
            set({
              matchError: "未找到我方出战卡组",
              toastMessage: "未找到我方出战卡组，请先选择合法 60 张卡组",
            });
            return false;
          }
          const legA = checkDeckLegality(deckA.cards, format);
          if (!legA.legal) {
            const msg = `我方卡组「${deckA.name}」不符合${formatLabel(format)}：${legA.reasons[0] ?? "规则校验未通过"}`;
            set({ matchError: msg, toastMessage: msg });
            return false;
          }

          let deckB = deckBId ? state.decks.find((d) => d.id === deckBId) : undefined;
          if (deckB) {
            const legB = checkDeckLegality(deckB.cards, format);
            if (!legB.legal) {
              if (mode === "solo_mirror" || mode === "ai_practice") {
                const msg = `对手卡组「${deckB.name}」不符合${formatLabel(format)}：${legB.reasons[0] ?? "规则校验未通过"}`;
                set({ matchError: msg, toastMessage: msg });
                return false;
              }
              deckB = undefined;
            }
          }
          if (!deckB) {
            deckB =
              state.decks.find(
                (d) => d.id !== deckA.id && checkDeckLegality(d.cards, format).legal,
              ) ?? deckA;
          }

          // Online AI Practice via real backend (uses requestId / Idempotency-Key, no client seed)
          if (mode === "ai_practice" && state.serverOnline && state.authToken) {
            const token = state.authToken;
            const gen = sessionGeneration;
            const requestId = nextClientCommandId("ai-start");
            registerRemoteHandlersOnce();
            set({ pendingMatchRequest: null, matchError: null, pausedReason: null });
            void (async () => {
              try {
                await remoteClient.ensureConnected(token);
                const res = await apiClient.startAiMatch({
                  deckId: resolveRemoteDeckId(deckA.id),
                  format,
                  opponentDeckId: resolveRemoteDeckId(deckB.id),
                  aiDifficulty,
                  requestId,
                });
                if (!isSessionCurrent(gen, token)) return;
                expectedMatchIds.add(res.matchId);
                matchMetaCache.set(res.matchId, res.matchMeta);
                applyRemoteBattleView(res.envelope, res.matchMeta);
                remoteClient.setReconnectContext({
                  matchId: res.matchId,
                  spectateRoomCode: null,
                });
                remoteClient.joinBattle(res.matchId);
              } catch {
                if (!isSessionCurrent(gen, token)) return;
                const snapshot = dojoTransport.startMatch({
                  matchId: `m-${Date.now().toString(36)}`,
                  mode,
                  format,
                  deckA: deckA.cards,
                  deckB: deckB.cards,
                  deckAName: deckA.name,
                  deckBName: deckB.name,
                  seatAName: state.account.nickname,
                  seatBName: `道馆 AI（${aiDifficulty === "tactical" ? "战术" : "入门"}）`,
                  aiDifficulty,
                  ...(seed !== undefined ? { seed } : {}),
                });
                set({
                  activeMatch: snapshot,
                  pendingMatchRequest: null,
                  matchError: null,
                  incomingInvite: null,
                  route: snapshot.envelope.view.turn > 0 ? "battle" : "prematch",
                });
              }
            })();
            return true;
          }

          try {
            const snapshot = dojoTransport.startMatch({
              matchId: `m-${Date.now().toString(36)}`,
              mode,
              format,
              deckA: deckA.cards,
              deckB: deckB.cards,
              deckAName: deckA.name,
              deckBName: deckB.name,
              seatAName: mode === "solo_mirror" ? "我方 A" : state.account.nickname,
              seatBName:
                opponentName ??
                (mode === "solo_mirror"
                  ? "对手 B"
                  : mode === "ai_practice"
                    ? `道馆 AI（${aiDifficulty === "tactical" ? "战术" : "入门"}）`
                    : "切磋对手"),
              aiDifficulty,
              ...(seed !== undefined ? { seed } : {}),
            });
            set({
              activeMatch: snapshot,
              pendingMatchRequest: null,
              matchError: null,
              pausedReason: null,
              incomingInvite: null,
              route: snapshot.envelope.view.turn > 0 ? "battle" : "prematch",
            });
            return true;
          } catch (err) {
            const msg =
              err instanceof Error ? err.message : "启动对局失败，请检查双方卡组是否为合法 60 张";
            set({ matchError: msg, toastMessage: msg });
            return false;
          }
        },

        confirmReplaceMatch: () => {
          const pending = get().pendingMatchRequest;
          if (!pending) return;
          const cur = get().activeMatch;
          if (cur?.isRemote && !cur.isSpectator && !cur.ended) {
            const oldMatchId = cur.matchId;
            const gen = sessionGeneration;
            const tok = get().authToken;
            expectedMatchIds.delete(oldMatchId);
            remoteClient.setReconnectContext({ matchId: null, spectateRoomCode: null });
            set({
              pendingMatchRequest: null,
              activeMatch: null,
              onlineMatchId: null,
              pausedReason: null,
            });
            void apiClient
              .concedeMatch(oldMatchId)
              .catch(() => undefined)
              .finally(() => {
                if (!isSessionCurrent(gen, tok)) return;
                dojoTransport.clear();
                get().startMatch(pending, { forceReplace: true });
              });
            return;
          }
          dojoTransport.clear();
          set({ pendingMatchRequest: null, activeMatch: null, onlineMatchId: null });
          get().startMatch(pending, { forceReplace: true });
        },

        cancelReplaceMatch: () => set({ pendingMatchRequest: null }),

        setActiveSeat: (seat) => {
          const cur = get().activeMatch;
          if (cur?.isRemote) return;
          const next = dojoTransport.setActiveSeat(seat);
          if (next) set({ activeMatch: next });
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

          if (current.isRemote) {
            const gen = sessionGeneration;
            const tok = get().authToken;
            try {
              const { ack, viaHttp } = await remoteClient.sendBattleCommand(cmd);
              if (!isSessionCurrent(gen, tok)) return false;
              if (ack.status !== "accepted" && ack.status !== "idempotent_replay") {
                set({
                  matchError:
                    ack.status === "unresolved_ruling"
                      ? "触发待裁定规则，已安全暂停在上一状态"
                      : ack.status === "stale"
                        ? "指令令牌已过期，正在同步最新棋盘..."
                        : `操作未通过引擎校验（${ack.status}）`,
                  ...(ack.status === "unresolved_ruling"
                    ? { pausedReason: PAUSED_RULING_MESSAGE }
                    : {}),
                });
                if (ack.status === "stale") {
                  remoteClient.joinBattle(current.matchId);
                }
                return false;
              }
              set({ matchError: null });
              if (viaHttp) {
                const viewRes = await apiClient.getMatchView(current.matchId);
                if (isSessionCurrent(gen, tok)) {
                  applyRemoteBattleView(viewRes.envelope, viewRes.matchMeta);
                  if (viewRes.result) applyRemoteBattleResult(viewRes.result);
                }
              }
              return true;
            } catch {
              set({ matchError: "指令发送失败，请检查网络连接" });
              return false;
            }
          }

          const ack = await dojoTransport.submitCommand(seat, cmd);
          const snap = dojoTransport.getSnapshot();
          if (ack.status !== "accepted" || !snap) {
            set({
              matchError:
                ack.status === "unresolved_ruling"
                  ? "触发待裁定规则，已安全暂停在上一状态"
                  : ack.status === "stale"
                    ? "指令令牌已过期，请重新操作"
                    : `操作未通过引擎校验（${ack.status}）`,
            });
            return false;
          }
          set({
            activeMatch: snap,
            matchError: null,
            route: snap.ended ? "result" : snap.envelope.view.turn > 0 ? "battle" : "prematch",
          });
          if (snap.ended) {
            get().finishMatchToResult();
          }
          return true;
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

          if (current.isRemote) {
            const gen = sessionGeneration;
            const tok = get().authToken;
            try {
              const { ack, viaHttp } = await remoteClient.sendBattleCommand(cmd);
              if (!isSessionCurrent(gen, tok)) return false;
              if (ack.status !== "accepted" && ack.status !== "idempotent_replay") {
                set({
                  matchError:
                    ack.status === "unresolved_ruling"
                      ? "触发待裁定规则，已安全暂停"
                      : `选择未能提交（${ack.status}）`,
                  ...(ack.status === "unresolved_ruling"
                    ? { pausedReason: PAUSED_RULING_MESSAGE }
                    : {}),
                });
                if (ack.status === "stale") {
                  remoteClient.joinBattle(current.matchId);
                }
                return false;
              }
              set({ matchError: null });
              if (viaHttp) {
                const viewRes = await apiClient.getMatchView(current.matchId);
                if (isSessionCurrent(gen, tok)) {
                  applyRemoteBattleView(viewRes.envelope, viewRes.matchMeta);
                  if (viewRes.result) applyRemoteBattleResult(viewRes.result);
                }
              }
              return true;
            } catch {
              set({ matchError: "选择提交失败，请检查网络连接" });
              return false;
            }
          }

          const ack = await dojoTransport.submitCommand(seat, cmd);
          const snap = dojoTransport.getSnapshot();
          if (ack.status !== "accepted" || !snap) {
            set({
              matchError:
                ack.status === "unresolved_ruling"
                  ? "触发待裁定规则，已安全暂停"
                  : `选择未能提交（${ack.status}）`,
            });
            return false;
          }
          set({
            activeMatch: snap,
            matchError: null,
            route: snap.ended ? "result" : snap.envelope.view.turn > 0 ? "battle" : "prematch",
          });
          if (snap.ended) {
            get().finishMatchToResult();
          }
          return true;
        },

        stepAiTurn: async () => {
          if (get().activeMatch?.isRemote) return false;
          if (!dojoTransport.isAiTurnOrPrompt()) return false;
          const res = await dojoTransport.stepAiOnce();
          if (res.snapshot) {
            set({
              activeMatch: res.snapshot,
              matchError: res.error ?? null,
              route: res.snapshot.ended
                ? "result"
                : res.snapshot.envelope.view.turn > 0
                  ? "battle"
                  : "prematch",
            });
            if (res.snapshot.ended) {
              get().finishMatchToResult();
            }
          }
          return res.stepped;
        },

        retryAiTurn: () => {
          if (get().activeMatch?.isRemote) return;
          const snap = dojoTransport.resumeAiAfterError();
          if (snap) {
            set({ activeMatch: snap, matchError: null });
          }
        },

        concedeMatch: () => {
          const current = get().activeMatch;
          if (!current || current.isSpectator) return;

          if (current.isRemote) {
            const gen = sessionGeneration;
            const tok = get().authToken;
            void apiClient
              .concedeMatch(current.matchId)
              .then(({ result }) => {
                if (!isSessionCurrent(gen, tok)) return;
                if (get().route !== "result" || get().lastResult?.matchId !== result.matchId) {
                  applyRemoteBattleResult(result);
                }
              })
              .catch(() => {
                if (isSessionCurrent(gen, tok)) {
                  remoteClient.concedeBattle(current.matchId);
                }
              });
            return;
          }

          const seat = current.mode === "solo_mirror" ? current.activeSeat : "A";
          const snap = dojoTransport.concede(seat);
          if (snap) {
            set({ activeMatch: snap });
            get().finishMatchToResult();
          }
        },

        finishMatchToResult: () => {
          const snap = dojoTransport.getSnapshot();
          const summary = dojoTransport.buildResultSummary();
          if (!snap || !summary) return;
          const record: MatchHistoryRecord = {
            id: summary.matchId,
            dateLabel: "刚刚",
            mode: snap.mode,
            format: snap.format,
            myDeckName: snap.deckAName,
            opponentName: snap.seatBName,
            opponentDeckName: snap.deckBName,
            result: summary.winner === "A" ? "win" : summary.winner === "B" ? "loss" : "draw",
            prizeScore: summary.prizeScore,
            stats: summary.stats,
            keyCardPrintIds: summary.keyCardPrintIds,
            turnHighlights: snap.logs.slice(-8).map((l) => ({
              turn: Math.max(1, l.turn),
              actor: l.seat === "A" ? snap.seatAName : l.seat === "B" ? snap.seatBName : "系统",
              summary: l.text,
            })),
          };
          set((state) => ({
            lastResult: summary,
            lastResultRole: "A",
            lastMatchLogs: snap.logs,
            history: [record, ...state.history.filter((h) => h.id !== record.id)].slice(0, 20),
            route: "result",
          }));
        },

        clearActiveMatch: () => {
          leaveSpectateChannelIfActive();
          dojoTransport.clear();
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
      name: "open-poke-dojo-client-v1",
      partialize: (state) => ({
        authToken: state.authToken,
        onlineMatchId: state.onlineMatchId,
        account: state.account,
        decks: state.decks,
        editingDeckId: state.editingDeckId,
        friends: state.friends,
        friendRequests: state.friendRequests,
        history: state.history,
      }),
      merge: (persistedState, currentState) => {
        const clean = sanitizePersistedSlice(persistedState);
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
