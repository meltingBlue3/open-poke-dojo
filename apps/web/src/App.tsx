import { useEffect } from "react";
import { QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import { dojoQueryClient } from "./services/queries";
import { useDojoStore } from "./services/dojoStore";
import { BattleSessionContext } from "./services/battleSession";
import { CARD_CATALOG } from "./services/catalog";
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
    <BattleSessionContext.Provider
      value={{ ...state, catalog: state.activeMatch?.faces ?? CARD_CATALOG }}
    >
      {state.route === "prematch" ? <PreMatchScreen /> : <BattleScreen />}
    </BattleSessionContext.Provider>
  );
}

function RouteView() {
  const route = useDojoStore((s) => s.route);
  const loggedIn = useDojoStore((s) => s.account.loggedIn);

  if (!loggedIn && route !== "login") {
    return <LoginScreen />;
  }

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
