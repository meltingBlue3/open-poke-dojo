import { type Action, type Decision, type SeatId } from "@open-poke-dojo/engine";
import { type DeckCardEntry, type Format } from "@open-poke-dojo/cards/client";
import { type MatchMode, type PublicCardFaces } from "@open-poke-dojo/protocol";
import { type Difficulty } from "@open-poke-dojo/simulator";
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
import { type ServerFriendRoom, type ServerReplayResponse } from "../apiClient";
import {
  type BattleLogEntry,
  type ClientMatchResultSummary,
  type MatchSnapshot,
} from "../matchView";
import type { StoreRuntime } from "./runtime";
import type { RemoteBattle } from "./remoteBattle";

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

export type DeckSyncStatus = "idle" | "saving" | "saved" | "error";

export interface UnsavedDeckDraft {
  name: string;
  format: Format;
}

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
  keyCardPrintIds: string[];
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

export const INITIAL_FRIENDS: FriendItem[] = [];
export const INITIAL_REQUESTS: FriendRequestItem[] = [];
export const INITIAL_HISTORY: MatchHistoryRecord[] = [];
export function cloneInitialDecks(): UserDeck[] {
  return [];
}
export const VALID_AVATARS = new Set<string>(AVATAR_OPTIONS.map((a) => a.id));
export const VALID_CARD_BACKS = new Set<string>(CARD_BACK_OPTIONS.map((c) => c.id));
export const VALID_PLAYMATS = new Set<string>(PLAYMAT_OPTIONS.map((p) => p.id));
export const VALID_COINS = new Set<string>(COIN_OPTIONS.map((c) => c.id));

export const PAUSED_RULING_MESSAGE =
  "触发待裁定规则，对局已安全暂停在最后一次已提交状态（不会判负）。";
export type RealtimeStatus = "idle" | "connected" | "reconnecting" | "offline";

export interface DojoStoreState {
  route: AppRoute;
  lobbyMode: MatchMode;
  authToken: string | null;
  serverOnline: boolean;
  realtimeStatus: RealtimeStatus;
  pendingRoomCode: string | null;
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
  unsavedDeckDraft: UnsavedDeckDraft | null;
  deckSyncStatus: DeckSyncStatus;
  deckSyncError: string | null;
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
  setPendingRoomCode: (code: string | null) => void;
  setLobbyMode: (mode: MatchMode) => void;
  openLobbyWithMode: (mode: MatchMode) => void;
  setZoomCard: (card: CardPresentation | null) => void;
  setZoomCollection: (collection: CardZoomCollection | null) => void;
  showToast: (msg: string) => void;
  clearToast: () => void;

  // Auth & onboarding
  loginWithAccount: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  registerAccount: (email: string, password: string) => Promise<{ ok: boolean; error?: string }>;
  changePassword: (
    currentPassword: string,
    newPassword: string,
  ) => Promise<{ ok: boolean; error?: string }>;
  deleteAccount: (password: string) => Promise<{ ok: boolean; error?: string }>;
  completeOnboarding: (nickname: string, avatar: AvatarAttribute) => Promise<void>;
  logout: () => void;
  updateProfile: (
    patch: Partial<Pick<TrainerAccount, "nickname" | "avatar" | "defaultDeckId">>,
  ) => void;
  updateCosmetics: (patch: Partial<TrainerCosmetics>) => void;
  updateSettings: (patch: Partial<TrainerSettings>) => void;

  // Decks
  builderOrigin:
    | null
    | { route: "home" }
    | {
        route: "play";
        editedId: string;
        deckAId: string | undefined;
        deckBId: string | undefined;
        slot: "A" | "B";
        aiDifficulty: Difficulty;
        allowSpectators: boolean;
        joinCode: string;
      };
  guardBuilderExit: ((leave: () => void) => void) | null;
  editDeckFrom: (deckId: string, origin: NonNullable<DojoStoreState["builderOrigin"]>) => void;
  saveBuilderDeck: (deck: UserDeck) => Promise<UserDeck>;
  setEditingDeckId: (deckId: string) => void;
  startNewDeckDraft: (format?: Format) => void;
  updateNewDeckDraft: (patch: Partial<UnsavedDeckDraft>) => void;
  clearNewDeckDraft: () => void;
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
  changeFriendRoomDeck: (roomCode: string, deckId: string) => void;
  setFriendRoomReady: (roomCode: string, ready: boolean, deckId?: string) => void;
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

export type StoreSet = (
  update: Partial<DojoStoreState> | ((state: DojoStoreState) => Partial<DojoStoreState>),
) => void;
export type StoreGet = () => DojoStoreState;
export interface StoreContext {
  set: StoreSet;
  get: StoreGet;
  runtime: StoreRuntime;
  battle: RemoteBattle;
}
