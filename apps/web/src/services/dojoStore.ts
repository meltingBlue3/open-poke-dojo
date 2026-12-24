import { create } from "zustand";
import { persist } from "zustand/middleware";
import { type DojoStoreState } from "./store/types";
import { createPersistOptions } from "./store/persistence";
import { StoreRuntime } from "./store/runtime";
import { RemoteBattle } from "./store/remoteBattle";
import { initialState } from "./store/initialState";
import { createDeckSlice } from "./store/deckSlice";
import { createSocialSlice } from "./store/socialSlice";
import { createOnlineSlice } from "./store/onlineSlice";
import { createMatchSlice } from "./store/matchSlice";
import { createAccountSlice } from "./store/accountSlice";

export const useDojoStore = create<DojoStoreState>()(
  persist((set, get) => {
    const runtime = new StoreRuntime(set, get);
    const battle = new RemoteBattle(set, get, runtime);
    const ctx = { set, get, runtime, battle };
    return {
      ...initialState(),
      ...createAccountSlice(ctx),
      ...createDeckSlice(ctx),
      ...createSocialSlice(ctx),
      ...createOnlineSlice(ctx),
      ...createMatchSlice(ctx),
    };
  }, createPersistOptions()),
);
export type {
  AppRoute,
  ResultViewerRole,
  UserDeck,
  TrainerSettings,
  TrainerCosmetics,
  TrainerAccount,
  FriendItem,
  FriendRequestItem,
  IncomingDuelInvite,
  MatchHistoryRecord,
  LastResultMeta,
  StartMatchParams,
  DojoStoreState,
} from "./store/types";
export { DEFAULT_SETTINGS, DEFAULT_COSMETICS, DEFAULT_ACCOUNT, INITIAL_DECKS } from "./store/types";
export {
  normalizeServerDeckId,
  normalizeCosmeticsFromServer,
  normalizeSettingsFromServer,
  toServerSettings,
  computeDeckAccent,
} from "./store/profileMappers";
export { formatMatchSeatLabel, formatReplayTimelineHighlights } from "./store/matchMappers";
export { sanitizePersistedSlice } from "./store/persistence";
