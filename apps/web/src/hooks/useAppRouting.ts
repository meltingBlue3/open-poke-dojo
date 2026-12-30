import { useEffect, useRef } from "react";
import { probeServerHealth } from "../services/apiClient";
import { useDojoStore, type AppRoute } from "../services/dojoStore";
import { remoteClient } from "../services/remoteClient";

const ROOM_CODE_RE = /^\d{3}-\d{3}$/;

const ROUTE_PATHS: Record<AppRoute, string> = {
  login: "/login",
  onboard: "/onboard",
  home: "/home",
  play: "/play",
  prematch: "/prematch",
  battle: "/battle",
  result: "/result",
  decks: "/decks",
  builder: "/builder",
  gallery: "/gallery",
  friends: "/friends",
  profile: "/profile",
};

const RESTORABLE_ROUTES = new Set<AppRoute>([
  "home",
  "play",
  "decks",
  "builder",
  "gallery",
  "friends",
  "profile",
]);

const ROUTE_TITLES: Record<AppRoute, string> = {
  login: "登录",
  onboard: "创建训练家",
  home: "主页",
  play: "对战大厅",
  prematch: "赛前准备",
  battle: "实战对战",
  result: "对局结算",
  decks: "我的卡组",
  builder: "卡组构筑",
  gallery: "卡牌图鉴",
  friends: "好友中心",
  profile: "我的",
};

export function pathToRoute(pathname: string): AppRoute | null {
  const clean = pathname.replace(/\/+$/, "") || "/";
  if (clean === "/") return null;
  for (const [route, path] of Object.entries(ROUTE_PATHS) as [AppRoute, string][]) {
    if (path === clean) return route;
  }
  return null;
}

export function routeToPath(route: AppRoute): string {
  return ROUTE_PATHS[route];
}

export function parseRoomCodeFromSearch(search: string): string | null {
  const raw = new URLSearchParams(search).get("room")?.trim() ?? "";
  return ROOM_CODE_RE.test(raw) ? raw : null;
}

function useDocumentTitle(effectiveRoute: AppRoute) {
  const activeMatch = useDojoStore((s) => s.activeMatch);
  useEffect(() => {
    if (typeof document === "undefined") return;
    let label = ROUTE_TITLES[effectiveRoute];
    if (effectiveRoute === "battle" && activeMatch && !activeMatch.ended) {
      const view = activeMatch.envelope.view;
      const mySeat =
        activeMatch.envelope.observerRole.role === "player"
          ? activeMatch.envelope.observerRole.seat
          : activeMatch.activeSeat;
      if (activeMatch.isSpectator) label = "观战中";
      else label = view.current === mySeat ? "你的回合 · 对战中" : "对战中";
    }
    document.title = `${label} · Open Poké Dojo`;
  }, [
    effectiveRoute,
    activeMatch?.ended,
    activeMatch?.isSpectator,
    activeMatch?.activeSeat,
    activeMatch?.envelope.view.current,
    activeMatch?.envelope.observerRole.role,
  ]);
}

function useNetworkMonitor() {
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onOffline = () => {
      useDojoStore.setState({ serverOnline: false, realtimeStatus: "offline" });
    };
    const onOnline = () => {
      const { authToken } = useDojoStore.getState();
      if (authToken) {
        useDojoStore.setState({ realtimeStatus: "reconnecting" });
        remoteClient.connect(authToken);
      }
      void probeServerHealth(true).then((ok) => {
        useDojoStore.setState((s) => ({
          serverOnline: ok,
          realtimeStatus: ok
            ? s.realtimeStatus === "offline"
              ? authToken
                ? "reconnecting"
                : "idle"
              : s.realtimeStatus
            : "offline",
        }));
      });
    };
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, []);
}

function usePopStateSync(handlingPopRef: React.MutableRefObject<boolean>) {
  useEffect(() => {
    if (typeof window === "undefined") return;
    const onPopState = () => {
      const state = useDojoStore.getState();
      if (!state.account.loggedIn) {
        window.history.replaceState({ route: "login" }, "", routeToPath("login"));
        return;
      }
      if (!state.account.onboarded) {
        window.history.replaceState({ route: "onboard" }, "", routeToPath("onboard"));
        return;
      }
      const parsed = pathToRoute(window.location.pathname);
      const target: AppRoute = parsed && RESTORABLE_ROUTES.has(parsed) ? parsed : "home";
      if (target === state.route) return;
      if (state.route === "builder" && state.guardBuilderExit) {
        window.history.pushState({ route: "builder" }, "", routeToPath("builder"));
        state.guardBuilderExit(() => {
          handlingPopRef.current = true;
          useDojoStore.setState({ route: target, profileEntry: null, unsavedDeckDraft: null });
          window.history.replaceState({ route: target }, "", routeToPath(target));
        });
        return;
      }
      handlingPopRef.current = true;
      useDojoStore.setState({ route: target, profileEntry: null });
    };
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [handlingPopRef]);
}

export function useAppRouting() {
  const route = useDojoStore((s) => s.route);
  const loggedIn = useDojoStore((s) => s.account.loggedIn);
  const onboarded = useDojoStore((s) => s.account.onboarded);
  const sessionInitialized = useDojoStore((s) => s.sessionInitialized);
  const pendingRoomCode = useDojoStore((s) => s.pendingRoomCode);
  const setPendingRoomCode = useDojoStore((s) => s.setPendingRoomCode);

  const initialPathRef = useRef<AppRoute | null>(
    typeof window !== "undefined" ? pathToRoute(window.location.pathname) : null,
  );
  const appliedInitialRef = useRef(false);
  const handlingPopRef = useRef(false);
  const syncedOnceRef = useRef(false);

  useEffect(() => {
    if (typeof window === "undefined") return;
    const code = parseRoomCodeFromSearch(window.location.search);
    if (code) setPendingRoomCode(code);
  }, [setPendingRoomCode]);

  useEffect(() => {
    if (!sessionInitialized || !loggedIn || !onboarded) return;
    const state = useDojoStore.getState();
    if (pendingRoomCode) {
      appliedInitialRef.current = true;
      if (state.route !== "play" || state.lobbyMode !== "friend_room") {
        useDojoStore.setState({ lobbyMode: "friend_room", route: "play" });
      }
      return;
    }
    if (appliedInitialRef.current) return;
    appliedInitialRef.current = true;
    const target = initialPathRef.current;
    if (target && RESTORABLE_ROUTES.has(target) && state.route === "home") {
      const resolved =
        target === "builder" && !state.editingDeckId && !state.unsavedDeckDraft ? "decks" : target;
      useDojoStore.setState({ route: resolved });
    }
  }, [sessionInitialized, loggedIn, onboarded, pendingRoomCode]);

  const effectiveRoute: AppRoute = !loggedIn ? "login" : !onboarded ? "onboard" : route;

  useEffect(() => {
    if (typeof window === "undefined") return;
    if (!sessionInitialized && initialPathRef.current) return;
    if (loggedIn && onboarded && !appliedInitialRef.current && initialPathRef.current) return;
    const nextPath = routeToPath(effectiveRoute);
    const keepRoom = Boolean(pendingRoomCode) && (!loggedIn || !onboarded);
    const nextUrl = keepRoom
      ? `${nextPath}?room=${encodeURIComponent(pendingRoomCode!)}`
      : nextPath;
    const currentUrl = window.location.pathname + window.location.search;
    if (handlingPopRef.current) {
      handlingPopRef.current = false;
      if (currentUrl !== nextUrl)
        window.history.replaceState({ route: effectiveRoute }, "", nextUrl);
      return;
    }
    if (currentUrl === nextUrl) {
      syncedOnceRef.current = true;
      return;
    }
    const shouldReplace =
      !syncedOnceRef.current ||
      window.location.pathname === "/" ||
      effectiveRoute === "login" ||
      effectiveRoute === "onboard";
    syncedOnceRef.current = true;
    if (shouldReplace) window.history.replaceState({ route: effectiveRoute }, "", nextUrl);
    else window.history.pushState({ route: effectiveRoute }, "", nextUrl);
  }, [effectiveRoute, sessionInitialized, loggedIn, onboarded, pendingRoomCode]);

  usePopStateSync(handlingPopRef);
  useDocumentTitle(effectiveRoute);
  useNetworkMonitor();
}
