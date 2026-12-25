import { useState, useEffect } from "react";
import type { PlayerPrompt } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";

export function useBattlePromptState() {
  // Board-direct mandatory prompt local working states
  const [allocations, setAllocations] = useState<number[]>([]);
  const [evolveBenchSelected, setEvolveBenchSelected] = useState<string[]>([]);
  const [overflowBenchSelected, setOverflowBenchSelected] = useState<number[]>([]);
  const [transferSourceSlot, setTransferSourceSlot] = useState<number | null>(null);
  const [transferTargetSlot, setTransferTargetSlot] = useState<number | null>(null);
  const [transferHoverSlot, setTransferHoverSlot] = useState<number | null>(null);
  return {
    state: {
      allocations,
      setAllocations,
      evolveBenchSelected,
      overflowBenchSelected,
      setOverflowBenchSelected,
      transferSourceSlot,
      transferTargetSlot,
      transferHoverSlot,
      setTransferHoverSlot,
    },
    setEvolveBenchSelected,
    setTransferSourceSlot,
    setTransferTargetSlot,
  };
}
export type PromptState = ReturnType<typeof useBattlePromptState>;

export function useBattlePromptSync(
  activeBoardPrompt: PlayerPrompt | null,
  promptMeta: BattleViewEnvelope["view"]["promptMeta"],
  local: PromptState,
) {
  const { setEvolveBenchSelected, setTransferSourceSlot, setTransferTargetSlot } = local;
  const { setTransferHoverSlot, setAllocations, setOverflowBenchSelected } = local.state;
  // Synchronize board-direct prompt working states when prompt generation changes
  useEffect(() => {
    setTransferHoverSlot(null);
    if (activeBoardPrompt?.kind === "allocate_counters") {
      setAllocations(activeBoardPrompt.options.map(() => 0));
    } else {
      setAllocations([]);
    }
    setEvolveBenchSelected([]);
    setOverflowBenchSelected([]);
    if (!activeBoardPrompt || activeBoardPrompt.reason === "counter_source") {
      setTransferSourceSlot(null);
      setTransferTargetSlot(null);
    } else if (activeBoardPrompt.reason === "counter_target") {
      if (promptMeta?.transferFrom !== undefined) {
        setTransferSourceSlot(promptMeta.transferFrom);
      }
      setTransferTargetSlot(null);
    } else if (activeBoardPrompt.reason === "counter_count") {
      if (promptMeta?.transferFrom !== undefined) {
        setTransferSourceSlot(promptMeta.transferFrom);
      }
      if (promptMeta?.transferTo !== undefined) {
        setTransferTargetSlot(promptMeta.transferTo);
      }
    }
  }, [
    activeBoardPrompt?.generation,
    activeBoardPrompt?.kind,
    activeBoardPrompt?.reason,
    activeBoardPrompt?.options,
    promptMeta?.transferFrom,
    promptMeta?.transferTo,
  ]);
}
