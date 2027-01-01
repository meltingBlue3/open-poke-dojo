import type { ReactElement } from "react";
import type { PlayerPrompt, SeatId, Decision } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import type { BattleSession } from "../../../services/battleSession";
import type { PromptModalState } from "./usePromptModalState";
import { getPromptCandidates } from "./promptCandidates";
import { toggleCardSearchRef } from "./cardSearchHelpers";
import { CardSearchPromptModal } from "./CardSearchPromptModal";
import { LookTopPromptModal } from "./LookTopPromptModal";

export function renderSelectCardsPrompt({
  prompt,
  seat,
  envelope,
  catalog,
  setZoomCard,
  isMobile,
  peekButton,
  onSubmitDecision,
  state,
}: {
  prompt: PlayerPrompt;
  seat: SeatId;
  envelope: BattleViewEnvelope;
  catalog: BattleSession["catalog"];
  setZoomCard: BattleSession["setZoomCard"];
  isMobile: boolean;
  peekButton: ReactElement;
  onSubmitDecision: (decision: Decision) => void;
  state: PromptModalState;
}) {
  const {
    dialogRef,
    category,
    setCategory,
    sortByName,
    setSortByName,
    selectedStrings,
    setSelectedStrings,
  } = state;
  const promptMeta = envelope.view.promptMeta;
  const selfPlayer = envelope.view.players[seat];
  const maxAllowed = prompt.exact ?? prompt.max;
  const toggleRef = (ref: string) => {
    setSelectedStrings((prev) => toggleCardSearchRef(prompt, prev, ref));
  };
  const candidates = getPromptCandidates(prompt, seat, selfPlayer);
  const sourcePrint = promptMeta?.sourcePrint;
  const sourceName = sourcePrint ? catalog[sourcePrint]?.name : undefined;

  if (
    ["look_top", "look_lost", "look_discard", "look_choose_discard_draw"].includes(
      prompt.filterDesc ?? "",
    )
  ) {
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
      category={category}
      sortByName={sortByName}
      selectedStrings={selectedStrings}
      candidates={candidates}
      peekButton={peekButton}
      onChangeCategory={setCategory}
      onToggleSortByName={() => setSortByName((prev) => !prev)}
      onToggleRef={toggleRef}
      onZoomCard={setZoomCard}
      onSubmitDecision={onSubmitDecision}
    />
  );
}
