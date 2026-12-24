import { type DeckCardEntry, type Format } from "@open-poke-dojo/cards/client";
import { cardsForFormat } from "../catalog";
import { type DeckRecord, type TrainerProfile } from "@open-poke-dojo/protocol";
import { type CardBackId, type CoinId, type PlaymatId } from "@open-poke-dojo/ui";
import { type ServerFriend, type ServerFriendRequest } from "../apiClient";
import {
  type UserDeck,
  type TrainerSettings,
  type TrainerCosmetics,
  type TrainerAccount,
  type FriendItem,
  type FriendRequestItem,
  DEFAULT_COSMETICS,
  VALID_AVATARS,
  VALID_CARD_BACKS,
  VALID_PLAYMATS,
  VALID_COINS,
} from "./types";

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

export function mapServerDeck(record: DeckRecord): UserDeck {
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

export function mapServerFriend(f: ServerFriend): FriendItem {
  return {
    trainerId: f.trainerId,
    nickname: f.nickname,
    avatar: VALID_AVATARS.has(f.avatar) ? f.avatar : "grass",
    status: f.online ? "online" : "offline",
    favoriteDeckName: "标准构筑卡组",
    favoriteCardPrints: [],
  };
}

export function mapServerFriendRequest(r: ServerFriendRequest): FriendRequestItem {
  return {
    id: r.id,
    fromTrainerId: r.from,
    fromNickname: `训练家 ${r.from.slice(-4)}`,
    avatar: "water",
    note: "请求添加你为道馆好友",
    status: r.status,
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
export function applyServerProfileToAccount(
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
