import {
  DEFAULT_ACCOUNT,
  INITIAL_DECKS,
  INITIAL_FRIENDS,
  INITIAL_REQUESTS,
  INITIAL_HISTORY,
} from "./types";

export function initialState() {
  return {
    route: "login" as const,
    commandPending: false,
    lobbyMode: "online_matchmaking" as const,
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
    unsavedDeckDraft: null,
    deckSyncStatus: "idle" as const,
    deckSyncError: null,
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
    lastResultRole: "A" as const,
    lastResultMeta: null,
    lastMatchLogs: [],
    matchError: null,
    soloAutoSwitch: true,
    battleAskAttack: false,
    battleAimLine: true,
    battleSidebarCollapsed: false,
    profileEntry: null,
  };
}
