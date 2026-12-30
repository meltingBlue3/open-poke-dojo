import { type SeatId } from "@open-poke-dojo/engine";
import { type TrainerProfile } from "@open-poke-dojo/protocol";
import { apiClient } from "../apiClient";
import { type DojoStoreState, type StoreContext } from "./types";
import { toServerSettings } from "./profileMappers";

function createSetSoloAutoSwitch({ set, get }: StoreContext): DojoStoreState["setSoloAutoSwitch"] {
  return (soloAutoSwitch) => {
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
  };
}

function createSetBattleAskAttack({ set }: StoreContext): DojoStoreState["setBattleAskAttack"] {
  return (battleAskAttack) => set({ battleAskAttack });
}

function createSetBattleAimLine({ set }: StoreContext): DojoStoreState["setBattleAimLine"] {
  return (battleAimLine) => set({ battleAimLine });
}

function createSetBattleSidebarCollapsed({
  set,
}: StoreContext): DojoStoreState["setBattleSidebarCollapsed"] {
  return (battleSidebarCollapsed) => set({ battleSidebarCollapsed });
}

function navigate({ get, set }: StoreContext, destination: Partial<DojoStoreState>) {
  const { route, guardBuilderExit, builderOrigin } = get();
  const leave = () =>
    set({
      profileEntry: null,
      unsavedDeckDraft: null,
      builderOrigin:
        route === "builder" && destination.route === "play" && builderOrigin?.route === "play"
          ? builderOrigin
          : null,
      ...destination,
    });
  if (route === "builder" && guardBuilderExit) guardBuilderExit(leave);
  else leave();
}

function createOpenProfile(ctx: StoreContext): DojoStoreState["openProfile"] {
  return (section, match) =>
    navigate(ctx, { route: "profile", profileEntry: { section, ...(match ? { match } : {}) } });
}

function createSetRoute(ctx: StoreContext): DojoStoreState["setRoute"] {
  return (route) => {
    if (route === "builder") ctx.set({ route, profileEntry: null, builderOrigin: null });
    else navigate(ctx, { route });
  };
}

function createSetLobbyMode({ set }: StoreContext): DojoStoreState["setLobbyMode"] {
  return (lobbyMode) => set({ lobbyMode });
}

function createOpenLobbyWithMode({ set }: StoreContext): DojoStoreState["openLobbyWithMode"] {
  return (lobbyMode) => set({ lobbyMode, route: "play" });
}

function createSetZoomCard({ set }: StoreContext): DojoStoreState["setZoomCard"] {
  return (zoomCard) => set({ zoomCard, zoomCollection: null });
}

function createSetZoomCollection({ set }: StoreContext): DojoStoreState["setZoomCollection"] {
  return (zoomCollection) => set({ zoomCollection, zoomCard: null });
}

function createShowToast({ set }: StoreContext): DojoStoreState["showToast"] {
  return (toastMessage) => set({ toastMessage });
}

function createClearToast({ set }: StoreContext): DojoStoreState["clearToast"] {
  return () => set({ toastMessage: null });
}

function createUpdateProfile({ set, get, runtime }: StoreContext): DojoStoreState["updateProfile"] {
  return (patch) => {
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
          ? runtime.resolveRemoteDeckId(patch.defaultDeckId)
          : null;
      }
      runtime.enqueueProfileSync(() => apiClient.patchProfile(payload));
    }
  };
}

function createUpdateCosmetics({
  set,
  get,
  runtime,
}: StoreContext): DojoStoreState["updateCosmetics"] {
  return (patch) => {
    set((state) => ({
      account: {
        ...state.account,
        cosmetics: { ...state.account.cosmetics, ...patch },
      },
    }));
    const { serverOnline, authToken, account } = get();
    if (serverOnline && authToken) {
      const cosmetics = { ...account.cosmetics };
      runtime.enqueueProfileSync(() => apiClient.patchProfile({ cosmetics }));
    }
  };
}

function createUpdateSettings({
  set,
  get,
  runtime,
}: StoreContext): DojoStoreState["updateSettings"] {
  return (patch) => {
    set((state) => ({
      account: {
        ...state.account,
        settings: { ...state.account.settings, ...patch },
      },
    }));
    const { serverOnline, authToken, account } = get();
    if (serverOnline && authToken) {
      const serverSettings = toServerSettings(account.settings);
      runtime.enqueueProfileSync(() => apiClient.patchProfile({ settings: serverSettings }));
    }
  };
}

export function createAccountProfile(ctx: StoreContext) {
  return {
    setSoloAutoSwitch: createSetSoloAutoSwitch(ctx),
    setBattleAskAttack: createSetBattleAskAttack(ctx),
    setBattleAimLine: createSetBattleAimLine(ctx),
    setBattleSidebarCollapsed: createSetBattleSidebarCollapsed(ctx),
    openProfile: createOpenProfile(ctx),
    setRoute: createSetRoute(ctx),
    setPendingRoomCode: (pendingRoomCode: string | null) => ctx.set({ pendingRoomCode }),
    setLobbyMode: createSetLobbyMode(ctx),
    openLobbyWithMode: createOpenLobbyWithMode(ctx),
    setZoomCard: createSetZoomCard(ctx),
    setZoomCollection: createSetZoomCollection(ctx),
    showToast: createShowToast(ctx),
    clearToast: createClearToast(ctx),
    updateProfile: createUpdateProfile(ctx),
    updateCosmetics: createUpdateCosmetics(ctx),
    updateSettings: createUpdateSettings(ctx),
  };
}
