import type { ReactElement } from "react";
import type { PlayerPrompt, SeatId, Decision } from "@open-poke-dojo/engine";
import { fitsCardSelection } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import type { BattleSession } from "../../../services/battleSession";
import type { PromptModalState } from "./usePromptModalState";
import { getPromptCandidates } from "./promptCandidates";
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
    search,
    setSearch,
    category,
    setCategory,
    selectedStrings,
    setSelectedStrings,
  } = state;
  const promptMeta = envelope.view.promptMeta;
  const selfPlayer = envelope.view.players[seat];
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
