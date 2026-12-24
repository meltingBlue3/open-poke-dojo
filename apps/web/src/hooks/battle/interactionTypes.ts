import type { Action, Decision, SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import type { CardPresentation, CardZoomCollection } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../utils/battleHud";
export interface UseBattleInteractionParams {
  env: BattleViewEnvelope | null;
  seat: SeatId;
  isPortraitBoard: boolean;
  isTouchInput: boolean;
  useSheetInspector: boolean;
  isSpectator: boolean;
  isPaused: boolean;
  commandPending: boolean;
  dragSensitivity: number;
  catalog: BattleCatalog;
  zoomCard: CardPresentation | null;
  zoomCollection?: CardZoomCollection | null | undefined;
  askAttack?: boolean | undefined;
  onChangeAskAttack?: ((value: boolean) => void) | undefined;
  aim?: boolean | undefined;
  onChangeAim?: ((value: boolean) => void) | undefined;
  onInspectFieldEntity?:
    | ((owner: "self" | "opp", slot: number, focusPrintId?: number, isToolPeek?: boolean) => void)
    | undefined;
  dispatchBattleAction: (seat: SeatId, action: Action) => Promise<boolean>;
  dispatchBattleDecision: (seat: SeatId, decision: Decision) => Promise<boolean>;
}
