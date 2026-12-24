import { type BattleViewEnvelope, type PublicCardFaces } from "@open-poke-dojo/protocol";
import { apiClient, type ServerMatchMeta } from "../apiClient";
import { remoteClient } from "../remoteClient";
import { type MatchSnapshot } from "../matchView";
import {
  type AppRoute,
  PAUSED_RULING_MESSAGE,
  type DojoStoreState,
  type StoreContext,
} from "./types";
import { buildRemoteSnapshot } from "./matchMappers";

function fetchMissingMeta(
  { set, get, runtime }: StoreContext,
  envelope: BattleViewEnvelope,
  state: DojoStoreState,
  cachedMeta: ServerMatchMeta | null,
): void {
  // Fetch full match metadata once per matchId so real player & deck names appear
  if (!cachedMeta && state.serverOnline && state.authToken) {
    const gen = runtime.sessionGeneration;
    const tok = state.authToken;
    void apiClient
      .getMatchView(envelope.matchId)
      .then(({ matchMeta }) => {
        if (!runtime.isSessionCurrent(gen, tok)) return;
        runtime.matchMetaCache.set(envelope.matchId, matchMeta);
        const latest = get().activeMatch;
        if (latest && latest.matchId === envelope.matchId) {
          set({
            activeMatch: buildRemoteSnapshot(
              latest.envelope,
              matchMeta,
              latest,
              matchMeta.roomCode,
              latest.faces,
            ),
            ...(matchMeta.status === "paused_unresolved"
              ? { pausedReason: PAUSED_RULING_MESSAGE }
              : {}),
          });
        }
      })
      .catch(() => undefined);
  }
}

function navigation(
  state: DojoStoreState,
  envelope: BattleViewEnvelope,
  snapshot: MatchSnapshot,
  forceRoute: AppRoute | undefined,
  cachedMeta: ServerMatchMeta | null,
  isNewMatch: boolean,
  isSpectator: boolean,
) {
  const shouldAutoNavigate =
    Boolean(forceRoute) ||
    isNewMatch ||
    state.route === "prematch" ||
    state.route === "play" ||
    state.route === "login" ||
    state.route === "onboard" ||
    state.route === "battle";

  const isPaused = cachedMeta?.status === "paused_unresolved";
  const targetRoute: AppRoute =
    forceRoute ??
    (isPaused
      ? "battle"
      : snapshot.ended
        ? isSpectator
          ? "battle"
          : "result"
        : envelope.view.turn > 0
          ? "battle"
          : "prematch");
  return { shouldAutoNavigate, isPaused, targetRoute };
}

export function applyRemoteBattleView(
  ctx: StoreContext,
  envelope: BattleViewEnvelope,
  metaOverride: ServerMatchMeta | null | undefined,
  forceRoute: AppRoute | undefined,
  faces: PublicCardFaces,
): void {
  const { set, get, runtime } = ctx;
  const state = get();
  const isSpectator = envelope.observerRole.role !== "player";

  if (!runtime.isAuthorizedMatch(envelope.matchId, isSpectator)) {
    return;
  }

  if (!runtime.acceptObserverVersion(envelope)) return;
  runtime.expectedMatchIds.add(envelope.matchId);

  if (metaOverride) {
    runtime.matchMetaCache.set(envelope.matchId, metaOverride);
  }
  const cachedMeta = metaOverride ?? runtime.matchMetaCache.get(envelope.matchId) ?? null;
  const prev = state.activeMatch;
  const snapshot = buildRemoteSnapshot(
    envelope,
    cachedMeta,
    prev,
    state.spectatingRoomCode ?? state.activeRoom?.roomCode ?? null,
    faces,
  );
  fetchMissingMeta(ctx, envelope, state, cachedMeta);
  const isNewMatch = prev?.matchId !== envelope.matchId;
  const { shouldAutoNavigate, isPaused, targetRoute } = navigation(
    state,
    envelope,
    snapshot,
    forceRoute,
    cachedMeta,
    isNewMatch,
    isSpectator,
  );

  set({
    activeMatch: snapshot,
    ...(isNewMatch ||
    prev?.activeSeat !== snapshot.activeSeat ||
    prev?.isSpectator !== snapshot.isSpectator
      ? { zoomCard: null, zoomCollection: null }
      : {}),
    matchError: null,
    matchmakingActive: false,
    ...(isPaused ? { pausedReason: PAUSED_RULING_MESSAGE } : {}),
    ...(isSpectator
      ? { spectatingMatchId: envelope.matchId }
      : {
          onlineMatchId: snapshot.ended ? null : envelope.matchId,
          activeRoom: null,
        }),
    ...(shouldAutoNavigate ? { route: targetRoute } : {}),
  });

  reconnectBattle(envelope, state, snapshot, isSpectator);
}

function reconnectBattle(
  envelope: BattleViewEnvelope,
  state: DojoStoreState,
  snapshot: MatchSnapshot,
  isSpectator: boolean,
) {
  if (isSpectator) {
    remoteClient.setReconnectContext({
      matchId: null,
      spectateRoomCode: state.spectatingRoomCode,
    });
  } else {
    remoteClient.setReconnectContext({
      matchId: snapshot.ended || snapshot.mode === "solo_mirror" ? null : envelope.matchId,
      spectateRoomCode: null,
    });
  }
}
