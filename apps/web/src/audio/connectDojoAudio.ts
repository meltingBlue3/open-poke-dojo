import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import { closingLabel } from "../hooks/battle/fx/lifecycle";
import { battleSpeed, CLOSING_MS } from "../hooks/battle/fx/timing";
import { useDojoStore, type AppRoute, type DojoStoreState } from "../services/dojoStore";
import { resultSound, setupSounds, type PlayBattleSounds } from "./battleSounds";
import { DojoAudio } from "./DojoAudio";

function onBoard(route: AppRoute) {
  return route === "prematch" || route === "battle";
}

function wantsEffects(state: DojoStoreState) {
  return state.account.settings.sfxEnabled && (onBoard(state.route) || state.route === "play");
}

function canPlayEffects({ account, pausedReason }: DojoStoreState) {
  const { volume, sfxEnabled } = account.settings;
  return !document.hidden && !pausedReason && volume > 0 && sfxEnabled;
}

function zoomed(state: DojoStoreState) {
  return Boolean(state.zoomCard || state.zoomCollection?.items.length);
}

function disconnected(state: DojoStoreState) {
  return state.realtimeStatus === "reconnecting" || state.realtimeStatus === "offline";
}

function finishLiveMatch(
  player: DojoAudio,
  current: DojoStoreState,
  previous: DojoStoreState,
  recoveringMatchId?: string,
) {
  const after = current.activeMatch?.envelope;
  if (
    !after ||
    !onBoard(previous.route) ||
    previous.activeMatch?.matchId !== after.matchId ||
    previous.activeMatch.ended ||
    after.matchId === recoveringMatchId ||
    disconnected(current) ||
    !canPlayEffects(current)
  )
    return;
  const sound = resultSound(after, current.lastResult);
  if (!sound) return;
  const closing =
    closingLabel(after.view) && !window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return player.finish(
    sound,
    closing ? (CLOSING_MS / 1000) * battleSpeed(current.account.settings.animationSpeed) : 0,
  );
}

// Keep browser resources scoped to one mounted app. Only a deliberate user
// gesture can create the audio graph, never hydration or a socket event.
export function createDojoAudioSession() {
  let player: DojoAudio | null = null;
  let recoveringMatchId: string | undefined;
  let pending: BattleViewEnvelope | undefined;

  function close() {
    player?.close();
    player = null;
    pending = undefined;
  }

  function sync(state: DojoStoreState, previous?: DojoStoreState) {
    if (!player) return;
    const { account, route } = state;
    const { volume, bgmEnabled, sfxEnabled } = account.settings;
    const ending = route === "result" && sfxEnabled;
    if (!account.loggedIn || !account.onboarded || !(bgmEnabled || wantsEffects(state) || ending)) {
      close();
      return;
    }
    if (
      document.hidden ||
      volume === 0 ||
      state.activeMatch?.envelope.observerRole.role === "public_replay"
    ) {
      pending = undefined;
      player.pause();
      return;
    }
    player.volume(volume);
    player.zoom(zoomed(state));
    const phrase =
      ending && previous ? finishLiveMatch(player, state, previous, recoveringMatchId) : undefined;
    player.setMusic(bgmEnabled ? (onBoard(route) ? "match" : "lobby") : null, phrase);
    if (!ending && (!sfxEnabled || !onBoard(route))) player.stopEffects();
    if (wantsEffects(state)) player.preload();
  }

  function unlock(event: Event) {
    const state = useDojoStore.getState();
    const { loggedIn, onboarded, settings } = state.account;
    if (!event.isTrusted || document.hidden || !loggedIn || !onboarded || !settings.volume) return;
    if (!settings.bgmEnabled && !wantsEffects(state)) return;
    if (state.activeMatch?.envelope.observerRole.role === "public_replay") return;
    try {
      if (!player) {
        player = new DojoAudio();
        sync(state);
      } else player.resume();
    } catch {
      // The browser may disable Web Audio. Navigation and play stay available.
    }
  }

  const play: PlayBattleSounds = (sounds, speed) => {
    const state = useDojoStore.getState();
    if (!pending || state.activeMatch?.envelope !== pending) return;
    pending = undefined;
    if (canPlayEffects(state)) player?.play(sounds, speed);
  };

  function updateMix(current: DojoStoreState, previous: DojoStoreState) {
    const role = (state: DojoStoreState) => state.activeMatch?.envelope.observerRole.role;
    if (
      current.account !== previous.account ||
      current.route !== previous.route ||
      role(current) !== role(previous)
    )
      sync(current, previous);
    else if (zoomed(current) !== zoomed(previous)) player?.zoom(zoomed(current));
  }

  function update(current: DojoStoreState, previous: DojoStoreState) {
    updateMix(current, previous);
    const after = current.activeMatch?.envelope;
    const before = previous.activeMatch?.envelope;
    if (disconnected(current)) {
      recoveringMatchId = after?.matchId;
      pending = undefined;
      player?.stopEffects();
      return;
    }
    if (after === before) return;
    pending = undefined;
    // Silence the recovered board, but keep opening cues for a new match.
    const interrupted = recoveringMatchId;
    recoveringMatchId = undefined;
    if (!player || !after || after.matchId === interrupted || !canPlayEffects(current)) return;
    if (after.observerRole.role === "public_replay") return;
    if (current.route === "prematch") {
      if (previous.route === "play" || previous.route === "prematch") {
        player.play(
          setupSounds(before, after),
          battleSpeed(current.account.settings.animationSpeed),
        );
      }
      return;
    }
    if (onBoard(previous.route) && before?.matchId === after.matchId) pending = after;
  }

  function connect() {
    const visibility = () => sync(useDojoStore.getState());
    const stop = useDojoStore.subscribe(update);
    const gestures = ["pointerup", "click", "keydown"];
    for (const type of gestures) window.addEventListener(type, unlock);
    document.addEventListener("visibilitychange", visibility);
    return () => {
      stop();
      document.removeEventListener("visibilitychange", visibility);
      for (const type of gestures) window.removeEventListener(type, unlock);
      close();
    };
  }
  return { connect, play };
}
