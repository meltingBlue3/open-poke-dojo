import { type TrainerProfile } from "@open-poke-dojo/protocol";
import { apiClient, setApiAuthToken } from "../apiClient";
import { remoteClient } from "../remoteClient";
import { type AppRoute, type StoreContext } from "./types";
import { mapServerDeck, applyServerProfileToAccount } from "./profileMappers";

export async function hydrateFromServerAuth(
  ctx: StoreContext,
  token: string,
  profile: TrainerProfile | null,
  gen: number,
  explicitRoute?: AppRoute,
): Promise<boolean> {
  const { set, get, runtime, battle } = ctx;
  setApiAuthToken(token);
  battle.registerRemoteHandlersOnce();
  remoteClient.connect(token);

  const decks = (await apiClient.listDecks()).map(mapServerDeck);
  if (gen !== runtime.sessionGeneration) return false;
  const resolvedProfile = profile ?? (await apiClient.getMe()).profile;
  if (gen !== runtime.sessionGeneration) return false;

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
}
