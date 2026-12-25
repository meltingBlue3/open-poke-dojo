import { useEffect, useRef, useState } from "react";
import type { PlayerPrompt, SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import type { BattleCatalog } from "../../../utils/battleHud";
import { isBoardDirectPrompt } from "../logic/promptTargets";
import { describePeekSummary } from "../logic/promptText";

export function usePromptModalState(
  prompt: PlayerPrompt | null,
  seat: SeatId,
  boardDirectHandled: boolean,
  onPeekSummaryChange: ((summary: string) => void) | undefined,
  catalog: BattleCatalog,
  envelope: BattleViewEnvelope,
) {
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [selectedStrings, setSelectedStrings] = useState<string[]>([]);
  const [selectedNumbers, setSelectedNumbers] = useState<number[]>([]);
  const [allocations, setAllocations] = useState<number[]>([]);
  const [orderedOptions, setOrderedOptions] = useState<number[]>(() =>
    prompt?.kind === "choose_order" ? prompt.options.map(Number) : [],
  );

  useEffect(() => {
    setSearch("");
    setCategory("all");
    setSelectedStrings([]);
    setSelectedNumbers([]);
    if (prompt?.kind === "allocate_counters") {
      setAllocations(prompt.options.map(() => 0));
    } else {
      setAllocations([]);
    }
    if (prompt?.kind === "choose_order") {
      setOrderedOptions(prompt.options.map(Number));
    } else {
      setOrderedOptions([]);
    }
  }, [prompt?.generation, prompt?.kind, prompt?.options]);

  // Focus mandatory prompt dialog on appearance; mandatory engine prompts never dismiss on Escape.
  useEffect(() => {
    if (prompt && prompt.seat === seat && !(boardDirectHandled && isBoardDirectPrompt(prompt))) {
      dialogRef.current?.focus();
    }
  }, [prompt, seat, boardDirectHandled]);

  const currentSelectedCount =
    prompt?.kind === "select_cards"
      ? selectedStrings.length
      : prompt?.kind === "prize" || prompt?.kind === "overflow"
        ? selectedNumbers.length
        : 0;

  useEffect(() => {
    if (!onPeekSummaryChange || !prompt || prompt.seat !== seat) return;
    if (boardDirectHandled && isBoardDirectPrompt(prompt)) return;
    onPeekSummaryChange(describePeekSummary(prompt, currentSelectedCount, catalog, envelope));
  }, [
    onPeekSummaryChange,
    prompt,
    seat,
    boardDirectHandled,
    currentSelectedCount,
    catalog,
    envelope,
  ]);
  const moveOrderItem = (index: number, delta: number) => {
    const target = index + delta;
    if (target < 0 || target >= orderedOptions.length) return;
    setOrderedOptions((prev) => {
      const next = [...prev];
      const [item] = next.splice(index, 1);
      next.splice(target, 0, item!);
      return next;
    });
  };
  return {
    dialogRef,
    search,
    setSearch,
    category,
    setCategory,
    selectedStrings,
    setSelectedStrings,
    selectedNumbers,
    setSelectedNumbers,
    allocations,
    setAllocations,
    orderedOptions,
    moveOrderItem,
  };
}
export type PromptModalState = ReturnType<typeof usePromptModalState>;
