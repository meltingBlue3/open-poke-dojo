import type { BattleLegality, BoardTargets } from "./interactionDerivations";
import type { BattleUiState } from "./useBattleUiState";
import type { PromptState } from "./useBattlePromptState";
import type { BattleDispatch } from "./battleDispatch";

export function makePromptHandlers(
  { activeBoardPrompt }: BattleLegality,
  { promoteBenchSlots, selectTargetMap, evolveBenchSlotToRef, overflowBenchSlots }: BoardTargets,
  { setSelected }: BattleUiState,
  {
    setTransferSourceSlot,
    setTransferTargetSlot,
    setEvolveBenchSelected,
    state: { setOverflowBenchSelected },
  }: PromptState,
  { submitDecision }: BattleDispatch,
) {
  const handleSelfPromptClick = (slot: number, printId: number) => {
    if (!activeBoardPrompt) return;
    if (activeBoardPrompt.kind === "promote" && promoteBenchSlots.has(slot)) {
      submitDecision({ kind: "promote", bench: slot - 1 });
      return;
    }
    if (activeBoardPrompt.kind === "select_target") {
      const targetRef = selectTargetMap.get(`self:${slot}`);
      if (targetRef) {
        if (activeBoardPrompt.reason === "counter_source") {
          setTransferSourceSlot(slot);
        }
        submitDecision({ kind: "select_target", target: targetRef });
      }
      return;
    }
    if (activeBoardPrompt.kind === "select_cards" && activeBoardPrompt.zone === "bench") {
      const searchRef = evolveBenchSlotToRef.get(slot);
      if (searchRef) {
        const maxAllowed = activeBoardPrompt.exact ?? activeBoardPrompt.max;
        setEvolveBenchSelected((prev) =>
          prev.includes(searchRef)
            ? prev.filter((x) => x !== searchRef)
            : prev.length < maxAllowed
              ? [...prev, searchRef]
              : prev,
        );
      }
      return;
    }
    if (activeBoardPrompt.kind === "allocate_counters") {
      return;
    }
    if (
      activeBoardPrompt.kind === "overflow" &&
      activeBoardPrompt.overflow?.kind === "bench" &&
      slot > 0 &&
      overflowBenchSlots.has(slot)
    ) {
      const benchIdx = slot - 1;
      const exact = activeBoardPrompt.exact ?? activeBoardPrompt.max ?? 1;
      setOverflowBenchSelected((prev) =>
        prev.includes(benchIdx)
          ? prev.filter((x) => x !== benchIdx)
          : prev.length < exact
            ? [...prev, benchIdx]
            : prev,
      );
      return;
    }
    setSelected({ kind: "field", owner: "self", slot, printId });
  };
  const handleOppPromptClick = (slot: number) => {
    if (activeBoardPrompt?.kind === "select_target") {
      const targetRef = selectTargetMap.get(`opp:${slot}`);
      if (targetRef) {
        if (activeBoardPrompt.reason === "counter_target") {
          setTransferTargetSlot(slot);
        }
        submitDecision({ kind: "select_target", target: targetRef });
      }
      return true;
    }
    if (activeBoardPrompt?.kind === "allocate_counters") {
      return true;
    }
    return false;
  };
  return { handleSelfPromptClick, handleOppPromptClick };
}
export type PromptHandlers = ReturnType<typeof makePromptHandlers>;
