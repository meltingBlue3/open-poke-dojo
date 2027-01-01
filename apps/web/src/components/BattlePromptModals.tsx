import type { SeatId, Decision, PlayerPrompt } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import { useBattleSession } from "../services/battleSession";
import { canPeekBoard, isBoardDirectPrompt, isPrizePrompt } from "./battle/logic/promptTargets";
import { usePromptModalState } from "./battle/prompts/usePromptModalState";
import { renderSelectCardsPrompt } from "./battle/prompts/SelectCardsPrompt";
import { CopyAttackPromptModal } from "./battle/prompts/CopyAttackPromptModal";
import { GenericPromptModal } from "./battle/prompts/GenericPromptModal";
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
  peeking?: boolean;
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
  peeking = false,
  onTogglePeek,
  onPeekSummaryChange,
  onSubmitDecision,
}: BattlePromptModalsProps) {
  const { catalog, setZoomCard } = useBattleSession();
  const prompt: PlayerPrompt | null = envelope.prompt;
  const state = usePromptModalState(
    prompt,
    seat,
    boardDirectHandled,
    onPeekSummaryChange,
    catalog,
    envelope,
    peeking,
  );
  if (!prompt || prompt.seat !== seat) return null;
  if (boardDirectHandled && isBoardDirectPrompt(prompt)) return null;

  const { dialogRef, selectedNumbers, setSelectedNumbers, allocations, setAllocations } = state;
  const { orderedOptions, moveOrderItem } = state;
  const promptMeta = envelope.view.promptMeta;
  const selfPlayer = envelope.view.players[seat];
  const peekButton = (
    <PeekToggleButton
      show={canPeekBoard(prompt, null, false)}
      isMobile={isMobile}
      onTogglePeek={onTogglePeek}
    />
  );

  // 1. Prize Picker: 2x3 6-slot grid with smooth selection/flip transitions
  if (isPrizePrompt(prompt, promptMeta)) {
    const prizePlayer = envelope.view.players[prompt.targetSeat ?? seat];
    return (
      <PrizePromptModal
        key={`${seat}-${prompt.generation}`}
        prizeAction={promptMeta?.prizeAction}
        prompt={prompt}
        catalog={catalog}
        faceUpPrizes={prizePlayer.faceUpPrizes}
        prizes={prizePlayer.prizes}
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
  if (prompt.kind === "select_cards")
    return renderSelectCardsPrompt({
      prompt,
      seat,
      envelope,
      catalog,
      setZoomCard,
      isMobile,
      peekButton,
      onSubmitDecision,
      state,
    });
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
      onMoveOrderItem={moveOrderItem}
      onZoomCard={setZoomCard}
      onSubmitDecision={onSubmitDecision}
    />
  );
}
