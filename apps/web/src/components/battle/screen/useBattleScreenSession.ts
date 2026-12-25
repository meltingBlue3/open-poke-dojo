import { useRef } from "react";
import type { SeatId } from "@open-poke-dojo/engine";
import { getPlaymatTheme } from "@open-poke-dojo/ui";
import { useBattleSession } from "../../../services/battleSession";
import { useBattleTimers } from "../../../hooks/useBattleTimers";
import { useBattleInteraction } from "../../../hooks/useBattleInteraction";
import { useBattleEventFx } from "../../../hooks/useBattleEventFx";
import { useBattleBoardViewport, useBattleSidebar } from "./useBattleBoardViewport";
import { useInspectFieldEntity } from "./battleContextMenu";

export function useBattleScreenSession() {
  const layout = useBattleBoardViewport();
  const { isTouchInput, isPortraitBoard, forcePureArena, useSheetInspector } = layout;
  const session = useBattleSession();
  const {
    account,
    activeMatch,
    pausedReason,
    commandPending,
    catalog,
    zoomCard,
    zoomCollection = null,
    battleAskAttack,
    setBattleAskAttack,
    battleAimLine,
    setBattleAimLine,
    dispatchBattleAction,
    dispatchBattleDecision,
  } = session;
  const sidebar = useBattleSidebar(session, isPortraitBoard, forcePureArena);
  const boardRef = useRef<HTMLDivElement | null>(null);
  const env = activeMatch ? activeMatch.envelope : null;
  const isSpectator = Boolean(
    activeMatch?.isSpectator ||
    env?.observerRole.role === "spectator" ||
    env?.observerRole.role === "public_replay",
  );
  const isPaused = Boolean(pausedReason);
  const timers = useBattleTimers(env, Boolean(activeMatch?.ended), isPaused);
  const seat: SeatId =
    env?.observerRole.role === "player"
      ? env.observerRole.seat
      : activeMatch
        ? activeMatch.activeSeat
        : "A";
  const playmat = getPlaymatTheme(account.cosmetics.playmatId);
  const handleInspectFieldEntity = useInspectFieldEntity(env, seat, session);
  const ui = useBattleInteraction({
    env,
    seat,
    isPortraitBoard,
    isTouchInput,
    useSheetInspector,
    isSpectator,
    isPaused,
    commandPending,
    dragSensitivity: account.settings.dragSensitivity,
    catalog,
    zoomCard,
    zoomCollection,
    askAttack: battleAskAttack,
    onChangeAskAttack: setBattleAskAttack,
    aim: battleAimLine,
    onChangeAim: setBattleAimLine,
    onInspectFieldEntity: handleInspectFieldEntity,
    dispatchBattleAction,
    dispatchBattleDecision,
  });

  const fx = useBattleEventFx(env, seat, catalog, account.settings.animationSpeed);

  return {
    ...session,
    ...layout,
    ...sidebar,
    soloAutoSwitch: session.soloAutoSwitch ?? true,
    boardRef,
    env,
    isSpectator,
    isPaused,
    timers,
    seat,
    playmat,
    handleInspectFieldEntity,
    ui,
    fx,
  };
}
export type BattleScreenSession = ReturnType<typeof useBattleScreenSession>;
