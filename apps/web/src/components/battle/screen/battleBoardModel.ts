import type { SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import { asLiveEntity } from "../logic/models";
import { formatMatchSeatLabel } from "../../../services/store/matchMappers";
import type { BattleScreenSession } from "./useBattleScreenSession";

export const CARD_ASPECT_RATIO = 1.3967;

export function handCardWidth(owner: "self" | "opp", isPortraitBoard: boolean): number {
  return owner === "self" ? (isPortraitBoard ? 64 : 96) : isPortraitBoard ? 18 : 70;
}

function getBoardSizing(
  { viewport, isPortraitBoard, sidebarCollapsed, forcePureArena }: BattleScreenSession,
  selfPlayer: BattleViewEnvelope["view"]["players"]["A"],
) {
  // Board scale & sizing (preserves 960x800 Web/Landscape and 390x844 Portrait Mobile reference layout)
  const sidebarWidth = Math.min(320, viewport.w * 0.3);
  const effectiveSidebarWidth = isPortraitBoard || sidebarCollapsed ? 0 : sidebarWidth;
  // Keep the controls outside the 912px span between the outer pile edges.
  const availableWidth = forcePureArena
    ? (viewport.w - 228) / 912
    : (viewport.w - effectiveSidebarWidth) / 960;
  const scale = isPortraitBoard
    ? Math.min(viewport.w / 390, viewport.h / 844)
    : Math.min(availableWidth, viewport.h / 800);
  const safeScale = scale > 0 ? scale : 1;
  const mobileLogicalBoardW = isPortraitBoard ? Math.min(viewport.w / safeScale, 560) : 390;
  const handTrayW = isPortraitBoard ? Math.max(332, mobileLogicalBoardW - 58) : 640;
  const activeW = isPortraitBoard ? 92 : 104;
  const oppActiveW = isPortraitBoard ? 86 : 104;
  const oppBenchSize = (count: number) =>
    count > 5 ? (isPortraitBoard ? 38 : 70) : isPortraitBoard ? 56 : 84;
  const selfBenchSize = (count: number) =>
    count > 5 ? (isPortraitBoard ? 38 : 68) : isPortraitBoard ? 56 : 82;
  const handW = handCardWidth("self", isPortraitBoard);
  const pileW = isPortraitBoard ? 38 : 72;
  const prizeW = isPortraitBoard ? 17 : 44;
  const handStep = Math.max(
    Math.ceil(handW * 0.6),
    Math.min(handW + 4, (handTrayW - handW) / Math.max(1, selfPlayer.handCount - 1)),
  );
  return {
    sidebarWidth,
    effectiveSidebarWidth,
    scale,
    safeScale,
    activeW,
    oppActiveW,
    oppBenchSize,
    selfBenchSize,
    handW,
    pileW,
    prizeW,
    handStep,
  };
}

function canShowDropZone({
  ui,
  useSheetInspector,
  isPortraitBoard,
  sidebarCollapsed,
}: BattleScreenSession) {
  return (
    !ui.controlsLocked &&
    !ui.activeBoardPrompt &&
    !(useSheetInspector && ui.mobileSheetOpen) &&
    Boolean(ui.directHandAction) &&
    Boolean(ui.activeHandRef) &&
    (isPortraitBoard || sidebarCollapsed || Boolean(ui.drag))
  );
}

function isChoosing(ui: BattleScreenSession["ui"]) {
  return (
    (ui.mode.kind !== "idle" && ui.mode.kind !== "context") ||
    (ui.selected?.kind === "hand" && ui.validFieldTargets.size > 0) ||
    !!ui.costTrayCardRef ||
    !!ui.rawPrompt ||
    !!ui.drag
  );
}

export function getBattleBoardModel(
  session: BattleScreenSession,
  activeMatch: NonNullable<BattleScreenSession["activeMatch"]>,
  env: BattleViewEnvelope,
) {
  const { seat, ui, catalog, isSpectator, playmat, isPortraitBoard, viewport } = session;
  const view = env.view;
  const oppSeat: SeatId = seat === "A" ? "B" : "A";
  const selfPlayer = view.players[seat];
  const oppPlayer = view.players[oppSeat];
  const seatLabelOpts = {
    mode: activeMatch.mode,
    deckAName: activeMatch.deckAName,
    deckBName: activeMatch.deckBName,
  };
  const selfName = formatMatchSeatLabel(
    seat,
    activeMatch.seatAName,
    activeMatch.seatBName,
    seatLabelOpts,
  );
  const oppName = formatMatchSeatLabel(
    oppSeat,
    activeMatch.seatAName,
    activeMatch.seatBName,
    seatLabelOpts,
  );
  const isMyTurn =
    !ui.controlsLocked &&
    view.current === seat &&
    view.window === "M" &&
    !view.prompt &&
    !view.waiting;
  const selecting = isChoosing(ui);
  const passAction =
    isMyTurn && !selecting ? (ui.legalActions.find((a) => a.kind === "pass") ?? null) : null;
  const useStadium = ui.legalActions.find((a) => a.kind === "use_stadium");
  const stadiumCard = view.stadium ? catalog[view.stadium.print] : undefined;
  const toolsSuppressed = Boolean(view.stadium?.toolsSuppressed);
  const selfActiveEntity = asLiveEntity(selfPlayer.active);
  const oppActiveEntity = asLiveEntity(oppPlayer.active);
  const oppActiveCard = oppActiveEntity ? catalog[oppActiveEntity.print] : undefined;
  const sizing = getBoardSizing(session, selfPlayer);
  const opponentBack = "crimson-dojo";
  const isSoloMirror = !isSpectator && activeMatch.mode === "solo_mirror";
  const isTransferTargetStep = ui.activeBoardPrompt?.reason === "counter_target";

  const isWideMobile = isPortraitBoard && viewport.w / 390 > viewport.h / 844 + 0.01;

  const showFrostedDropZone = canShowDropZone(session);
  return {
    ...session,
    activeMatch,
    env,
    view,
    oppSeat,
    selfPlayer,
    oppPlayer,
    seatLabelOpts,
    selfName,
    oppName,
    isMyTurn,
    passAction,
    useStadium,
    stadiumCard,
    toolsSuppressed,
    selfActiveEntity,
    oppActiveEntity,
    oppActiveCard,
    ...sizing,
    opponentBack,
    isSoloMirror,
    isTransferTargetStep,
    playmatTone: playmat.tone,
    isWideMobile,
    showFrostedDropZone,
  };
}
export type BattleScreenModel = ReturnType<typeof getBattleBoardModel>;
