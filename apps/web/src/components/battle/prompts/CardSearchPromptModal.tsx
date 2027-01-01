import styles from "./CardSearchPromptModal.module.css";
import type { MouseEvent, ReactNode, RefObject } from "react";
import type { Decision, PlayerPrompt } from "@open-poke-dojo/engine";
import { fitsCardSelection } from "@open-poke-dojo/engine";
import { CardFace, type CardPresentation } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../../utils/battleHud";
import type { BattlePlayerView } from "../battleTypes";
import { selectionLabels } from "./promptShared";
import { HandDiscardTray } from "./HandDiscardTray";
import {
  candidateDisabledReason,
  filterAndSortCandidates,
  selectionHint,
} from "./cardSearchHelpers";
import {
  PickedCardSection,
  SearchCardTile,
  SearchToolbar,
  SelectableEmptyState,
} from "./CardSearchModalParts";

export interface CardSearchCandidate {
  searchRef: string;
  print: string | null;
  fallbackLabel: string;
  caption?: string;
}

export interface CardSearchPromptModalProps {
  prompt: PlayerPrompt;
  sourceName?: string | undefined;
  selfPlayer: BattlePlayerView;
  catalog: BattleCatalog;
  isMobile: boolean;
  dialogRef: RefObject<HTMLDivElement | null>;
  category: string;
  sortByName: boolean;
  selectedStrings: string[];
  candidates: CardSearchCandidate[];
  peekButton: ReactNode;
  onChangeCategory: (v: string) => void;
  onToggleSortByName: () => void;
  onToggleRef: (ref: string) => void;
  onZoomCard?: ((card: CardPresentation) => void) | undefined;
  onSubmitDecision: (decision: Decision) => void;
}

export function CardSearchPromptModal({
  prompt,
  sourceName,
  selfPlayer,
  catalog,
  isMobile,
  dialogRef,
  category,
  sortByName,
  selectedStrings,
  candidates,
  peekButton,
  onChangeCategory,
  onToggleSortByName,
  onToggleRef,
  onZoomCard,
  onSubmitDecision,
}: CardSearchPromptModalProps) {
  const minReq = prompt.exact ?? prompt.min ?? 0;
  const maxAllowed = prompt.exact ?? prompt.max;
  const validCount = fitsCardSelection(prompt, selectedStrings);

  if (prompt.zone === "hand" && !prompt.candidates) {
    return (
      <HandDiscardTray
        prompt={prompt}
        sourceName={sourceName}
        selfPlayer={selfPlayer}
        catalog={catalog}
        isMobile={isMobile}
        dialogRef={dialogRef}
        selectedStrings={selectedStrings}
        maxAllowed={maxAllowed}
        validCount={validCount}
        peekButton={peekButton}
        onToggleRef={onToggleRef}
        onZoomCard={onZoomCard}
        onSubmitDecision={onSubmitDecision}
      />
    );
  }

  const { title, confirm } = selectionLabels(prompt);
  const hint = selectionHint(prompt, selectedStrings);
  const skip = validCount && selectedStrings.length === 0;
  const baseLegalRefs = new Set(prompt.options.map(String));
  const selectedSet = new Set(selectedStrings);
  const candByRef = new Map(candidates.map((c) => [c.searchRef, c]));
  const pickedList = selectedStrings
    .map((ref) => candByRef.get(ref))
    .filter((c): c is CardSearchCandidate => Boolean(c));
  const visible = filterAndSortCandidates(candidates, catalog, selectedSet, category, sortByName);
  const selectableList = visible.filter((c) => baseLegalRefs.has(c.searchRef));
  const readonlyList = visible.filter((c) => !baseLegalRefs.has(c.searchRef));
  const showTools = candidates.length > 6;
  const showPicked = maxAllowed > 0;
  const hasCaptions = candidates.some((c) => Boolean(c.caption));
  const hasFilter = category !== "all";
  const showSourceTag = Boolean(sourceName && !title.includes(sourceName));
  const rangeText =
    maxAllowed === 0
      ? "（无可选项）"
      : minReq === maxAllowed
        ? `（选 ${maxAllowed} 张）`
        : `（可选 ${minReq}–${maxAllowed} 张）`;

  const handleContextMenu = (e: MouseEvent<HTMLDivElement>) => {
    const target = e.target instanceof Element ? e.target : null;
    const el = target?.closest<HTMLElement>("[data-card-print-id]");
    if (!el) return;
    const card = catalog[el.dataset.cardPrintId ?? ""];
    if (!card) return;
    e.preventDefault();
    onZoomCard?.(card);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid="deck-search-modal"
      data-filter={prompt.filterDesc}
      className={`prompt-scrim ${styles.scrim}`.trim()}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={`prompt-card search-dialog ${styles.dialog}`.trim()}
        onContextMenu={handleContextMenu}
      >
        <div className={styles.header}>
          <div className={styles.headerTitleWrap}>
            <div className={styles.titleRow}>
              {showSourceTag && <span className={styles.sourceTag}>{sourceName}</span>}
              <h3 className="prompt-title">
                {title}
                <span className={styles.range}>{rangeText}</span>
              </h3>
            </div>
            {hint && <div className="prompt-search-meta">{hint}</div>}
          </div>
          <div className={styles.actions}>
            {peekButton}
            <button
              type="button"
              data-testid="deck-search-confirm-btn"
              disabled={!validCount}
              onClick={() => onSubmitDecision({ kind: "select_cards", cards: selectedStrings })}
              className={
                skip
                  ? `btn btn-line search-confirm ${styles.confirmBtn}`
                  : `prompt-primary-btn search-confirm ${styles.confirmBtn}`
              }
            >
              {skip ? (prompt.zone === "prizes" ? "仅重洗" : "不选择") : confirm}
            </button>
          </div>
        </div>

        {showTools && (
          <div className={styles.topChrome}>
            <SearchToolbar
              category={category}
              sortByName={sortByName}
              onChangeCategory={onChangeCategory}
              onToggleSortByName={onToggleSortByName}
            />
          </div>
        )}

        <div className={styles.body}>
          {showPicked && (
            <PickedCardSection
              pickedList={pickedList}
              maxAllowed={maxAllowed}
              hasCaptions={hasCaptions}
              isMobile={isMobile}
              catalog={catalog}
              onToggleRef={onToggleRef}
              onZoomCard={onZoomCard}
            />
          )}

          <div>
            <div className="prompt-section-label mint">
              符合条件的可选卡牌 ({selectableList.length})
            </div>
            {selectableList.length > 0 ? (
              <div className={`prompt-card-grid ${isMobile ? "mobile" : ""}`.trim()}>
                {selectableList.map((cand) => {
                  const disabledReason = candidateDisabledReason(
                    prompt,
                    selectedStrings,
                    cand.searchRef,
                  );
                  const showGlow = maxAllowed === 1 ? selectedStrings.length === 0 : true;
                  return (
                    <SearchCardTile
                      key={cand.searchRef}
                      cand={cand}
                      card={cand.print !== null ? catalog[cand.print] : undefined}
                      picked={false}
                      playable={showGlow}
                      disabledReason={disabledReason}
                      onToggleRef={onToggleRef}
                      onZoomCard={onZoomCard}
                    />
                  );
                })}
              </div>
            ) : (
              <SelectableEmptyState
                hasAnyLegal={baseLegalRefs.size > 0}
                hasReadonly={readonlyList.length > 0}
                hasFilter={hasFilter}
                pickedCount={pickedList.length}
                onResetFilters={() => onChangeCategory("all")}
              />
            )}
          </div>

          {readonlyList.length > 0 && (
            <div className="prompt-readonly-section">
              <div className="prompt-section-label muted">其他卡牌 ({readonlyList.length})</div>
              <div className={`prompt-card-grid ${isMobile ? "mobile" : ""}`.trim()}>
                {readonlyList.map((cand) => {
                  const card = cand.print !== null ? catalog[cand.print] : undefined;
                  if (!card) return null;
                  return (
                    <CardFace
                      key={cand.searchRef}
                      card={card}
                      width="100%"
                      density="compact"
                      dimmed
                      onClick={() => onZoomCard?.(card)}
                      style={{ cursor: "zoom-in" }}
                    />
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
