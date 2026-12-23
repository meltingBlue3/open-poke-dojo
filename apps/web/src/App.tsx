import { CatalogRecovery } from "./components/CatalogRecovery";
import { useEffect } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import { dojoQueryClient, useCatalogProfiles } from "./services/queries";
import { useDojoStore } from "./services/dojoStore";
import { BattleSessionContext } from "./services/battleSession";
import { AppShell } from "./components/AppShell";
import { LoginScreen } from "./screens/LoginScreen";
import { OnboardScreen } from "./screens/OnboardScreen";
import { HomeScreen } from "./screens/HomeScreen";
import { PlayLobbyScreen } from "./screens/PlayLobbyScreen";
import { PreMatchScreen } from "./screens/PreMatchScreen";
import { BattleScreen } from "./screens/BattleScreen";
import { ResultScreen } from "./screens/ResultScreen";
import { DecksScreen } from "./screens/DecksScreen";
import { DeckBuilderScreen } from "./screens/DeckBuilderScreen";
import { GalleryScreen } from "./screens/GalleryScreen";
import { FriendsScreen } from "./screens/FriendsScreen";
import { ProfileScreen } from "./screens/ProfileScreen";

function BattleBoard() {
  const state = useDojoStore();
  return (
    <BattleSessionContext.Provider value={{ ...state, catalog: state.activeMatch?.faces ?? {} }}>
      {state.route === "prematch" ? <PreMatchScreen /> : <BattleScreen />}
    </BattleSessionContext.Provider>
  );
}

function RouteView() {
  const route = useDojoStore((s) => s.route);
  const loggedIn = useDojoStore((s) => s.account.loggedIn);
  const defaultDeckId = useDojoStore((s) => s.account.defaultDeckId);
  const editingDeckId = useDojoStore((s) => s.editingDeckId);
  const decks = useDojoStore((s) => s.decks);
  const activeDeck =
    decks.find((deck) => deck.id === (route === "builder" ? editingDeckId : defaultDeckId)) ??
    decks[0];
  const required =
    loggedIn && route === "decks"
      ? decks.map((deck) => deck.format)
      : loggedIn && (route === "home" || route === "builder") && activeDeck
        ? [activeDeck.format]
        : [];
  const profiles = useCatalogProfiles(required);

  if (!loggedIn && route !== "login") {
    return <LoginScreen />;
  }

  if (profiles.failed)
    return (
      <section role="alert" className="catalog-load-state">
        <CatalogRecovery error={profiles.error} retry={profiles.retry} />
      </section>
    );
  if (profiles.pending)
    return (
      <section role="status" className="catalog-load-state">
        正在加载卡组所属赛制的卡牌目录…
      </section>
    );

  switch (route) {
    case "login":
      return <LoginScreen />;
    case "onboard":
      return <OnboardScreen />;
    case "home":
      return <HomeScreen />;
    case "play":
      return <PlayLobbyScreen />;
    case "prematch":
    case "battle":
      return <BattleBoard />;
    case "result":
      return <ResultScreen />;
    case "decks":
      return <DecksScreen />;
    case "builder":
      return <DeckBuilderScreen />;
    case "gallery":
      return <GalleryScreen />;
    case "friends":
      return <FriendsScreen />;
    case "profile":
      return <ProfileScreen />;
  }
}

export function App() {
  const speed = useDojoStore((s) => s.account.settings.animationSpeed);
  const initializeSession = useDojoStore((s) => s.initializeSession);

  useEffect(() => {
    void initializeSession();
  }, [initializeSession]);

  return (
    <QueryClientProvider client={dojoQueryClient}>
      <MotionConfig reducedMotion={speed === "fast" ? "always" : "user"}>
        <AppShell>
          <RouteView />
        </AppShell>
      </MotionConfig>
    </QueryClientProvider>
  );
}
