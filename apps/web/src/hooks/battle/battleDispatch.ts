import type { Action, Decision } from "@open-poke-dojo/engine";
import type { UseBattleInteractionParams } from "./interactionTypes";
import type { useBattleUiState } from "./useBattleUiState";

export function makeBattleDispatch(
  { seat, dispatchBattleAction, dispatchBattleDecision }: UseBattleInteractionParams,
  { state: { setMobileSheetOpen, setMode }, setAttackAnim }: ReturnType<typeof useBattleUiState>,
) {
  const fireAction = (action: Action) => {
    setMobileSheetOpen(false);
    if (action.kind !== "card_action" || !action.targets?.length) {
      setMode({ kind: "idle" });
    }
    if (action.kind === "attack") {
      setAttackAnim("self");
      window.setTimeout(() => setAttackAnim(null), 420);
    }
    void dispatchBattleAction(seat, action);
  };

  const submitDecision = (decision: Decision) => {
    void dispatchBattleDecision(seat, decision);
  };
  return { fireAction, submitDecision };
}
export type BattleDispatch = ReturnType<typeof makeBattleDispatch>;
