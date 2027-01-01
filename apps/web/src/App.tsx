import "./components/builder/deckWorkbench.css";
import "./components/shell/clientCore.css";
import { CatalogRecovery } from "./components/CatalogRecovery";
import { useEffect, useState } from "react";
import { battleSpeed, CLOSING_MS } from "./hooks/battle/fx/timing";
import { closingLabel } from "./hooks/battle/fx/lifecycle";
import { QueryClientProvider } from "@tanstack/react-query";
import { MotionConfig } from "motion/react";
import { dojoQueryClient, useDeckProfiles } from "./services/queries";
import { useDojoStore } from "./services/dojoStore";
import { BattleSessionContext } from "./services/battleSession";
import { AppShell } from "./components/AppShell";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { BattleAudioContext } from "./audio/battleSounds";
import { createDojoAudioSession } from "./audio/connectDojoAudio";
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
  const { activeMatch, route, account } = state;
  const [entry] = useState(route);
  const [finished, setFinished] = useState(entry === "result");
  const speed = battleSpeed(account.settings.animationSpeed);
  const view = activeMatch?.envelope.view;
  const closing =
    route === "result" &&
    !finished &&
    view &&
    closingLabel(view) &&
    !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  // The store has already accepted the final state. Hold only the rendered
  // board, and skip this transition for resumed results or other finish reasons.
  useEffect(() => {
    if (!closing) return;
    const timer = window.setTimeout(() => setFinished(true), CLOSING_MS * speed);
    return () => window.clearTimeout(timer);
  }, [closing, speed]);
  if (route === "result" && !closing) return <ResultScreen />;
  return (
    <BattleSessionContext.Provider value={{ ...state, catalog: activeMatch?.faces ?? {} }}>
      {route === "prematch" ? (
        <PreMatchScreen />
      ) : (
        <BattleScreen opening={entry === "prematch"} closing={Boolean(closing)} />
      )}
    </BattleSessionContext.Provider>
  );
}

function RouteView() {
  const route = useDojoStore((s) => s.route);
  const matchId = useDojoStore((s) => s.activeMatch?.matchId);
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
    case "result":
      return <BattleBoard key={matchId} />;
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
  const initializeSession = useDojoStore((s) => s.initializeSession);
  const setRoute = useDojoStore((s) => s.setRoute);

  useEffect(() => {
    void initializeSession();
  }, [initializeSession]);

  useAppRouting();
  const [audio] = useState(createDojoAudioSession);
  useEffect(audio.connect, [audio]);

  return (
    <QueryClientProvider client={dojoQueryClient}>
      <MotionConfig reducedMotion="user">
        <AppShell>
          <ErrorBoundary onResetToHome={() => setRoute("home")}>
            <BattleAudioContext.Provider value={audio.play}>
              <RouteView />
            </BattleAudioContext.Provider>
          </ErrorBoundary>
        </AppShell>
      </MotionConfig>
    </QueryClientProvider>
  );
}
