import type { RefObject } from "react";
import type { Action, Decision, PlayerPrompt, SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import type { CardPresentation } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../../utils/battleHud";
import type { OpponentSpotlightState } from "../../../hooks/useBattleEventFx";
import type { BattlePlayerView, BoardInteractionMode, SelectedSubject } from "../logic/models";
import type { RetreatAnalysis } from "../logic/retreat";
export interface BoardGuideBannerProps {
  isMobile: boolean;
  isTouchInput?: boolean;
  useSheetInspector?: boolean;
  isSpectator: boolean;
  oppSeat: SeatId;
  oppName: string;
  envelope: BattleViewEnvelope;
  catalog: BattleCatalog;
  selfPlayer: BattlePlayerView;
  mode: BoardInteractionMode;
  selected: SelectedSubject;
  activePrompt: PlayerPrompt | null;
  retreatAnalysis: RetreatAnalysis;
  scriptChoiceCount: number;
  validHandTargetCount: number;
  allocations: number[];
  evolveBenchSelected: string[];
  overflowBenchSelected: number[];
  otherSeatPending: boolean;
  commandPending: boolean;
  onSetMode: (mode: BoardInteractionMode) => void;
  onCancelMode: () => void;
  onSubmitDecision: (decision: Decision) => void;
  onResetAllocations: () => void;
  onResetOverflowBench: () => void;
  onOpenMobileInspector: () => void;
  onSwitchSeat: (seat: SeatId) => void;
}
export interface BattleBoardOverlaysProps extends BoardGuideBannerProps {
  boardRef: RefObject<HTMLDivElement | null>;
  seat: SeatId;
  oppPlayer: BattlePlayerView;
  legalActions: readonly Action[];
  isMyTurn: boolean;
  retreatActions: readonly Extract<Action, { kind: "retreat" }>[];
  scriptActions: readonly Extract<Action, { kind: "card_action" }>[];
  transferSourceSlot: number | null;
  transferTargetSlot: number | null;
  transferHoverSlot: number | null;
  askAttack: boolean;
  scale?: number;
  spotlight?: OpponentSpotlightState | null;
  onFireAction: (action: Action) => void;
  onRequestConfirmAttack: (action: Action) => void;
  onToggleRetreatDiscard: (attIdx: number) => void;
  onStartRetreat: () => void;
  onZoomCard: (card: CardPresentation) => void;
  onInspectFieldEntity?:
    | ((owner: "self" | "opp", slot: number, focusPrintId?: number, isToolPeek?: boolean) => void)
    | undefined;
}
