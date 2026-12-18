import { create } from "zustand";
import { persist } from "zustand/middleware";
import type { Action, Decision, SeatId } from "@open-poke-dojo/engine";
import {
  CARD_CATALOG,
  PRESET_DECKS,
  validDraft,
  type CardCatalogEntry,
  type DeckCardEntry,
  type Format,
} from "@open-poke-dojo/cards";
import type { ClientCommandEnvelope, MatchMode } from "@open-poke-dojo/protocol";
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
import type {
  BattleLogEntry,
  ClientMatchResultSummary,
  LocalMatchSnapshot,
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

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

const VALID_AVATARS = new Set<string>(AVATAR_OPTIONS.map((a) => a.id));
const VALID_CARD_BACKS = new Set<string>(CARD_BACK_OPTIONS.map((c) => c.id));
const VALID_PLAYMATS = new Set<string>(PLAYMAT_OPTIONS.map((p) => p.id));
const VALID_COINS = new Set<string>(COIN_OPTIONS.map((c) => c.id));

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
  account: TrainerAccount;
  decks: UserDeck[];
  editingDeckId: string;
  friends: FriendItem[];
  friendRequests: FriendRequestItem[];
  history: MatchHistoryRecord[];
} {
  const obj = isRecord(raw) ? raw : {};

  // Sanitize decks (allow legitimate empty array; repair corrupted entries)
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
    decks = INITIAL_DECKS.map((d) => ({ ...d, cards: d.cards.map((c) => ({ ...c })) }));
  }

  // Sanitize account + nested cosmetics & settings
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

  return { account, decks, editingDeckId, friends, friendRequests, history };
}

interface DojoStoreState {
  route: AppRoute;
  lobbyMode: MatchMode;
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
  lastMatchLogs: BattleLogEntry[];
  matchError: string | null;

  // Navigation & global UI
  setRoute: (route: AppRoute) => void;
  setLobbyMode: (mode: MatchMode) => void;
  openLobbyWithMode: (mode: MatchMode) => void;
  setZoomCard: (card: CardCatalogEntry | null) => void;
  showToast: (msg: string) => void;
  clearToast: () => void;

  // Auth & onboarding
  loginWithAccount: (email: string) => void;
  registerAccount: (email: string) => void;
  loginAsGuest: () => void;
  completeOnboarding: (nickname: string, avatar: AvatarAttribute, deckId: string) => void;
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

  // Social
  addFriendById: (trainerId: string) => boolean;
  respondFriendRequest: (id: string, accept: boolean) => void;
  triggerDemoInvite: (friend?: FriendItem) => void;
  dismissInvite: () => void;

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

function nextClientCommandId(prefix: string): string {
  const id = `cli-${prefix}-${clientCmdSeq}`;
  clientCmdSeq += 1;
  return id;
}

export const useDojoStore = create<DojoStoreState>()(
  persist(
    (set, get) => ({
      route: "login",
      lobbyMode: "online_matchmaking",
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
      lastMatchLogs: [],
      matchError: null,

      setRoute: (route) => set({ route }),
      setLobbyMode: (lobbyMode) => set({ lobbyMode }),
      openLobbyWithMode: (lobbyMode) => set({ lobbyMode, route: "play" }),
      setZoomCard: (zoomCard) => set({ zoomCard }),
      showToast: (toastMessage) => set({ toastMessage }),
      clearToast: () => set({ toastMessage: null }),

      loginWithAccount: (email) => {
        const nick = email.split("@")[0]?.slice(0, 14) || "道馆训练家";
        set((state) => ({
          route: "home",
          account: {
            ...state.account,
            loggedIn: true,
            onboarded: true,
            guest: false,
            nickname: state.account.onboarded ? state.account.nickname : nick,
          },
        }));
      },

      registerAccount: (email) => {
        const nick = email.split("@")[0]?.slice(0, 14) || "新晋训练家";
        set((state) => ({
          route: "onboard",
          account: {
            ...state.account,
            loggedIn: true,
            onboarded: false,
            guest: false,
            nickname: nick,
          },
        }));
      },

      loginAsGuest: () => {
        set((state) => ({
          route: "onboard",
          account: {
            ...state.account,
            loggedIn: true,
            onboarded: false,
            guest: true,
            nickname: "游客训练家",
          },
        }));
      },

      completeOnboarding: (nickname, avatar, deckId) => {
        set((state) => ({
          route: "home",
          account: {
            ...state.account,
            loggedIn: true,
            onboarded: true,
            nickname: nickname.trim() || "道馆训练家",
            avatar,
            defaultDeckId: deckId,
          },
        }));
      },

      logout: () => {
        dojoTransport.clear();
        set((state) => ({
          route: "login",
          activeMatch: null,
          pendingMatchRequest: null,
          account: {
            ...state.account,
            loggedIn: false,
          },
        }));
      },

      updateProfile: (patch) =>
        set((state) => ({
          account: { ...state.account, ...patch },
        })),

      updateCosmetics: (patch) =>
        set((state) => ({
          account: {
            ...state.account,
            cosmetics: { ...state.account.cosmetics, ...patch },
          },
        })),

      updateSettings: (patch) =>
        set((state) => ({
          account: {
            ...state.account,
            settings: { ...state.account.settings, ...patch },
          },
        })),

      setEditingDeckId: (editingDeckId) => set({ editingDeckId }),

      createDeck: (name, format, cards = []) => {
        const deck: UserDeck = {
          id: `deck-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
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
        return deck;
      },

      updateDeck: (deckId, patch) =>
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
        })),

      duplicateDeck: (deckId) => {
        const src = get().decks.find((d) => d.id === deckId);
        if (!src) return null;
        return get().createDeck(`${src.name} (副本)`, src.format, src.cards);
      },

      deleteDeck: (deckId) =>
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
        }),

      restoreStarterDecks: () =>
        set((state) => {
          const fresh = INITIAL_DECKS.map((d) => ({ ...d, cards: d.cards.map((c) => ({ ...c })) }));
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

      respondFriendRequest: (id, accept) =>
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
        }),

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
          state.activeMatch.concededBy === null
        ) {
          set({ pendingMatchRequest: params });
          return false;
        }

        // Centralized two-deck legality validation for every launch entry point.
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
            // For quick invite / online / friend launches, fall back to a legal preset in the same format.
            deckB = undefined;
          }
        }
        if (!deckB) {
          deckB =
            state.decks.find(
              (d) => d.id !== deckA.id && checkDeckLegality(d.cards, format).legal,
            ) ?? deckA;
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
        dojoTransport.clear();
        set({ pendingMatchRequest: null, activeMatch: null });
        get().startMatch(pending, { forceReplace: true });
      },

      cancelReplaceMatch: () => set({ pendingMatchRequest: null }),

      setActiveSeat: (seat) => {
        const next = dojoTransport.setActiveSeat(seat);
        if (next) set({ activeMatch: next });
      },

      dispatchBattleAction: async (seat, action) => {
        const current = get().activeMatch;
        if (!current) return false;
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
        if (!current || !prompt) {
          set({ matchError: "当前没有需要确认的选择" });
          return false;
        }
        const cmd: ClientCommandEnvelope = {
          matchId: current.matchId,
          commandId: nextClientCommandId(`dec-${seat}`),
          expectedPromptGeneration: prompt.generation,
          payload: { type: "decision", decision },
        };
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
        const snap = dojoTransport.resumeAiAfterError();
        if (snap) {
          set({ activeMatch: snap, matchError: null });
        }
      },

      concedeMatch: () => {
        const current = get().activeMatch;
        if (!current) return;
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
          lastMatchLogs: snap.logs,
          history: [record, ...state.history.filter((h) => h.id !== record.id)].slice(0, 20),
          route: "result",
        }));
      },

      clearActiveMatch: () => {
        dojoTransport.clear();
        set({ activeMatch: null, matchError: null, pendingMatchRequest: null });
      },
    }),
    {
      name: "open-poke-dojo-client-v1",
      partialize: (state) => ({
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
