import { validDraft, type DeckCardEntry } from "@open-poke-dojo/cards/client";
import { catalog } from "../catalog";
import {
  type AvatarAttribute,
  type CardBackId,
  type CoinId,
  type PlaymatId,
} from "@open-poke-dojo/ui";
import {
  type AppRoute,
  type UserDeck,
  type TrainerSettings,
  type TrainerCosmetics,
  type TrainerAccount,
  type FriendItem,
  type FriendRequestItem,
  type MatchHistoryRecord,
  DEFAULT_SETTINGS,
  DEFAULT_COSMETICS,
  DEFAULT_ACCOUNT,
  INITIAL_FRIENDS,
  INITIAL_REQUESTS,
  INITIAL_HISTORY,
  cloneInitialDecks,
  VALID_AVATARS,
  VALID_CARD_BACKS,
  VALID_PLAYMATS,
  VALID_COINS,
  type DojoStoreState,
} from "./types";
import { computeDeckAccent } from "./profileMappers";

function isRecord(v: unknown): v is Record<string, unknown> {
  return Boolean(v) && typeof v === "object" && !Array.isArray(v);
}

function sanitizeDecks(obj: Record<string, unknown>): UserDeck[] {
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
  return decks;
}
function sanitizeCosmetics(rawCos: Record<string, unknown>): TrainerCosmetics {
  return {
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
}
function sanitizeSettings(rawSet: Record<string, unknown>): TrainerSettings {
  return {
    animationSpeed: rawSet.animationSpeed === "fast" ? "fast" : "standard",
    dragSensitivity: within(rawSet.dragSensitivity, 0.5, 2)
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
    volume: within(rawSet.volume, 0, 100) ? Math.round(rawSet.volume) : DEFAULT_SETTINGS.volume,
    allowInvites:
      typeof rawSet.allowInvites === "boolean"
        ? rawSet.allowInvites
        : DEFAULT_SETTINGS.allowInvites,
    allowSpectate:
      typeof rawSet.allowSpectate === "boolean"
        ? rawSet.allowSpectate
        : DEFAULT_SETTINGS.allowSpectate,
  };
}
function within(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}
function sanitizeAccount(obj: Record<string, unknown>, decks: UserDeck[]): TrainerAccount {
  const rawAcc = isRecord(obj.account) ? obj.account : {};
  const rawCos = isRecord(rawAcc.cosmetics) ? rawAcc.cosmetics : {};
  const rawSet = isRecord(rawAcc.settings) ? rawAcc.settings : {};
  const cosmetics = sanitizeCosmetics(rawCos);
  const settings = sanitizeSettings(rawSet);
  const firstDeckId = decks[0]?.id ?? "";
  const rawDefaultDeckId = typeof rawAcc.defaultDeckId === "string" ? rawAcc.defaultDeckId : "";
  const repairedDefaultDeckId = decks.some((d) => d.id === rawDefaultDeckId)
    ? rawDefaultDeckId
    : firstDeckId;

  return {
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

  const decks = sanitizeDecks(obj);
  const account = sanitizeAccount(obj, decks);
  const firstDeckId = decks[0]?.id ?? "";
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
export function createPersistOptions() {
  return {
    name: "open-poke-dojo-client-" + catalog.catalogNamespace,
    partialize: (state: DojoStoreState) => ({
      authToken: state.authToken,
      onlineMatchId: state.onlineMatchId,
      account: state.account,
      soloAutoSwitch: state.soloAutoSwitch,
      battleAskAttack: state.battleAskAttack,
      battleAimLine: state.battleAimLine,
      battleSidebarCollapsed: state.battleSidebarCollapsed,
      contentVersion: catalog.contentVersion,
    }),
    merge: (persistedState: unknown, currentState: DojoStoreState) => {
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
  };
}
