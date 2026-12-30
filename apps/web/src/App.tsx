import "./components/builder/deckWorkbench.css";
import "./components/shell/clientCore.css";
import { CatalogRecovery } from "./components/CatalogRecovery";
import { useEffect } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import { dojoQueryClient, useDeckProfiles } from "./services/queries";
import { useDojoStore } from "./services/dojoStore";
import { BattleSessionContext } from "./services/battleSession";
import { AppShell } from "./components/AppShell";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { useAppRouting } from "./hooks/useAppRouting";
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
  const required = loggedIn && route === "home" && activeDeck ? [activeDeck] : [];
  const profiles = useDeckProfiles(required);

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
        正在加载卡组用到的卡牌…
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
  const setRoute = useDojoStore((s) => s.setRoute);

  useEffect(() => {
    void initializeSession();
  }, [initializeSession]);

  useAppRouting();

  return (
    <QueryClientProvider client={dojoQueryClient}>
      <MotionConfig reducedMotion={speed === "fast" ? "always" : "user"}>
        <AppShell>
          <ErrorBoundary onResetToHome={() => setRoute("home")}>
            <RouteView />
          </ErrorBoundary>
        </AppShell>
      </MotionConfig>
    </QueryClientProvider>
  );
}
