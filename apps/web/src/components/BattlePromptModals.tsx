import { useEffect, useRef, useState } from "react";
import type { Decision, PlayerPrompt, SeatId } from "@open-poke-dojo/engine";
import { fitsCardSelection } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import { useBattleSession } from "../services/battleSession";
import { canPeekBoard, describePeekSummary, isBoardDirectPrompt } from "./battle/battleTypes";
import {
  CardSearchPromptModal,
  type CardSearchCandidate,
} from "./battle/prompts/CardSearchPromptModal";
import { CopyAttackPromptModal } from "./battle/prompts/CopyAttackPromptModal";
import { GenericPromptModal } from "./battle/prompts/GenericPromptModal";
import { LookTopPromptModal } from "./battle/prompts/LookTopPromptModal";
import { PrizePromptModal } from "./battle/prompts/PrizePromptModal";
import { PeekToggleButton } from "./battle/prompts/promptShared";

export interface BattlePromptModalsProps {
  seat: SeatId;
  envelope: BattleViewEnvelope;
  cardBackId: string;
  isMobile: boolean;
  animationSpeed?: "standard" | "fast";
  /** When true (live BattleScreen), board-direct prompts render on the board with zero scrim. */
  boardDirectHandled?: boolean;
  onTogglePeek?: (() => void) | undefined;
  onPeekSummaryChange?: ((summary: string) => void) | undefined;
  onSubmitDecision: (decision: Decision) => void;
}

export function BattlePromptModals({
  seat,
  envelope,
  cardBackId,
  isMobile,
  animationSpeed = "standard",
  boardDirectHandled = false,
  onTogglePeek,
  onPeekSummaryChange,
  onSubmitDecision,
}: BattlePromptModalsProps) {
  const { catalog, setZoomCard } = useBattleSession();
  const prompt: PlayerPrompt | null = envelope.prompt;
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("all");
  const [selectedStrings, setSelectedStrings] = useState<string[]>([]);
  const [selectedNumbers, setSelectedNumbers] = useState<number[]>([]);
  const [allocations, setAllocations] = useState<number[]>([]);
  const [orderedOptions, setOrderedOptions] = useState<number[]>([]);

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

  if (!prompt || prompt.seat !== seat) return null;
  if (boardDirectHandled && isBoardDirectPrompt(prompt)) return null;

  const promptMeta = envelope.view.promptMeta;
  const prizeAction = promptMeta?.prizeAction;
  const selfPlayer = envelope.view.players[seat];
  const peekButton = (
    <PeekToggleButton
      show={canPeekBoard(prompt, null, false)}
      isMobile={isMobile}
      onTogglePeek={onTogglePeek}
    />
  );

  // 1. Prize Picker: 2x3 6-slot grid with smooth selection/flip transitions
  if (prompt.kind === "prize" || (prompt.kind === "choose_option" && Boolean(prizeAction))) {
    return (
      <PrizePromptModal
        prizeAction={prizeAction}
        prompt={prompt}
        catalog={catalog}
        faceUpPrizes={selfPlayer.faceUpPrizes}
        prizes={selfPlayer.prizes}
        cardBackId={cardBackId}
        animationSpeed={animationSpeed}
        dialogRef={dialogRef}
        selectedNumbers={selectedNumbers}
        onChangeSelected={setSelectedNumbers}
        peekButton={peekButton}
        onSubmitDecision={onSubmitDecision}
      />
    );
  }

  // 2. Select Cards: Hand tray | Look-top showcase strip | Deck / Discard search
  if (prompt.kind === "select_cards") {
    const maxAllowed = prompt.exact ?? prompt.max;
    const toggleRef = (ref: string) => {
      setSelectedStrings((prev) =>
        prev.includes(ref)
          ? prev.filter((x) => x !== ref)
          : fitsCardSelection(prompt, [...prev, ref], true)
            ? [...prev, ref]
            : prev,
      );
    };

    const candidates: CardSearchCandidate[] =
      prompt.zone === "hand" && !prompt.candidates
        ? []
        : prompt.candidates
          ? prompt.candidates.map((c) => ({
              searchRef: c.searchRef,
              print: c.print,
              caption: c.owner
                ? `${c.owner === seat ? "我方" : "对手"} · ${c.host === undefined ? "竞技场" : c.host === 0 ? "战斗场" : "备战 " + c.host}`
                : c.units
                  ? `${c.units} 个能量`
                  : "",
              fallbackLabel: `卡牌 #${c.print}`,
            }))
          : prompt.options.map((opt) => {
              const refStr = String(opt);
              const trailingIdx = Number(refStr.split("-").at(-1));
              let resolvedPrint: number | null = null;
              if (Number.isSafeInteger(trailingIdx) && trailingIdx >= 0) {
                if (prompt.zone === "discard") {
                  resolvedPrint = selfPlayer.discard[trailingIdx] ?? null;
                } else if (prompt.zone === "bench") {
                  const mon = selfPlayer.bench[trailingIdx];
                  resolvedPrint = mon && !("faceDown" in mon) ? mon.print : null;
                }
              }
              return {
                searchRef: refStr,
                print: resolvedPrint,
                fallbackLabel: `${prompt.zone === "discard" ? "弃牌区" : "备战区"} #${trailingIdx + 1}`,
              };
            });

    const sourcePrint = promptMeta?.sourcePrint;
    const sourceName = sourcePrint ? catalog[sourcePrint]?.name : undefined;

    if (["look_top", "look_lost", "look_discard"].includes(prompt.filterDesc ?? "")) {
      return (
        <LookTopPromptModal
          prompt={prompt}
          sourceName={sourceName}
          candidates={candidates}
          catalog={catalog}
          isMobile={isMobile}
          dialogRef={dialogRef}
          selectedStrings={selectedStrings}
          peekButton={peekButton}
          onSelectRef={maxAllowed === 1 ? (ref) => setSelectedStrings([ref]) : toggleRef}
          onZoomCard={setZoomCard}
          onSubmitDecision={onSubmitDecision}
        />
      );
    }

    return (
      <CardSearchPromptModal
        prompt={prompt}
        sourceName={sourceName}
        selfPlayer={selfPlayer}
        catalog={catalog}
        isMobile={isMobile}
        dialogRef={dialogRef}
        search={search}
        category={category}
        selectedStrings={selectedStrings}
        candidates={candidates}
        peekButton={peekButton}
        onChangeSearch={setSearch}
        onChangeCategory={setCategory}
        onToggleRef={toggleRef}
        onZoomCard={setZoomCard}
        onSubmitDecision={onSubmitDecision}
      />
    );
  }

  // 3. Copy Attack Modal (Mew ex "基因侵入")
  if (
    prompt.kind === "resolve" &&
    (prompt.reason === "copy_attack" || prompt.reason === "copy_bench_attack")
  ) {
    const oppSeat: SeatId = seat === "A" ? "B" : "A";
    const oppActive = envelope.view.players[oppSeat].active;
    const oppMon = oppActive && !("faceDown" in oppActive) ? oppActive : null;
    const oppCard = oppMon ? catalog[oppMon.print] : undefined;
    return (
      <CopyAttackPromptModal
        prompt={prompt}
        oppMon={oppMon}
        oppCard={oppCard}
        ownBenchCards={selfPlayer.bench.map((e) =>
          "faceDown" in e ? undefined : catalog[e.print],
        )}
        isMobile={isMobile}
        dialogRef={dialogRef}
        peekButton={peekButton}
        onZoomCard={setZoomCard}
        onSubmitDecision={onSubmitDecision}
      />
    );
  }

  // 4. Generic & Standalone Fallback Prompts (RPS, Overflow, Order, Resolve, Coins, Promote/Target/Alloc)
  return (
    <GenericPromptModal
      prompt={prompt}
      seat={seat}
      envelope={envelope}
      catalog={catalog}
      isMobile={isMobile}
      animationSpeed={animationSpeed}
      dialogRef={dialogRef}
      selectedNumbers={selectedNumbers}
      allocations={allocations}
      orderedOptions={orderedOptions}
      peekButton={peekButton}
      onChangeSelectedNumbers={setSelectedNumbers}
      onChangeAllocations={setAllocations}
      onMoveOrderItem={(index, delta) => {
        const target = index + delta;
        if (target < 0 || target >= orderedOptions.length) return;
        setOrderedOptions((prev) => {
          const next = [...prev];
          const [item] = next.splice(index, 1);
          next.splice(target, 0, item!);
          return next;
        });
      }}
      onZoomCard={setZoomCard}
      onSubmitDecision={onSubmitDecision}
    />
  );
}
