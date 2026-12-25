import type { ReactNode, RefObject } from "react";
import type { Decision, PlayerPrompt } from "@open-poke-dojo/engine";
import { CardFace, UiIcon, type CardPresentation } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../../utils/battleHud";
import type { CardSearchCandidate } from "./CardSearchPromptModal";

export interface LookTopPromptModalProps {
  prompt: PlayerPrompt;
  sourceName?: string | undefined;
  candidates: CardSearchCandidate[];
  catalog: BattleCatalog;
  isMobile: boolean;
  dialogRef: RefObject<HTMLDivElement | null>;
  selectedStrings: string[];
  peekButton: ReactNode;
  onSelectRef: (ref: string) => void;
  onZoomCard?: ((card: CardPresentation) => void) | undefined;
  onSubmitDecision: (decision: Decision) => void;
}

export function LookTopPromptModal({
  prompt,
  sourceName,
  candidates,
  catalog,
  isMobile,
  dialogRef,
  selectedStrings,
  peekButton,
  onSelectRef,
  onZoomCard,
  onSubmitDecision,
}: LookTopPromptModalProps) {
  const minReq = prompt.exact ?? prompt.min ?? 0;
  const maxAllowed = prompt.exact ?? prompt.max;
  const validCount = selectedStrings.length >= minReq && selectedStrings.length <= maxAllowed;
  const remainder = destinationLabel(prompt.filterDesc);
  const chooseDiscard = prompt.filterDesc === "look_choose_discard_draw";
  const extra = candidates.length > maxAllowed;
  const legalSet = new Set(prompt.options.map(String));

  const handleLookTopClick = (ref: string) => {
    if (!legalSet.has(ref)) return;
    if (selectedStrings.includes(ref) && maxAllowed === 1) {
      onSubmitDecision({ kind: "select_cards", cards: [ref] });
      return;
    }
    onSelectRef(ref);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="查看牌库顶"
      data-testid="look-top-strip"
      className="prompt-scrim light"
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className={`prompt-card look-top-panel ${isMobile ? "mobile" : ""} ${candidates.length > 2 ? "multi" : ""}`.trim()}
      >
        <div className="prompt-modal-hd center">
          <h3 className="prompt-title">
            {sourceName ? `${sourceName} · ` : ""}查看牌库顶 {candidates.length} 张
          </h3>
          {peekButton}
        </div>
        <p className="prompt-subtitle">
          {chooseDiscard
            ? "查看后选择加入手牌，或弃置并补抽 1 张。"
            : `选择 ${maxAllowed} 张加入手牌${extra ? `，其余${remainder}` : ""}`}
        </p>
        <div className={`look-top-row ${isMobile ? "mobile" : ""}`.trim()}>
          {candidates.map((cand) => {
            const card = cand.print !== null ? catalog[cand.print] : undefined;
            const picked = selectedStrings.includes(cand.searchRef);
            const otherPicked = !chooseDiscard && validCount && !picked;
            const legal = legalSet.has(cand.searchRef);
            return (
              <div key={cand.searchRef} className="look-top-item">
                {card ? (
                  <div className="search-card-tile">
                    <CardFace
                      card={card}
                      width={candidates.length > 2 ? "100%" : isMobile ? 132 : 168}
                      density="full"
                      playable={legal && !picked}
                      selected={picked}
                      dimmed={otherPicked}
                      onClick={
                        legal ? () => handleLookTopClick(cand.searchRef) : () => onZoomCard?.(card)
                      }
                    />
                    <button
                      type="button"
                      className="pzoom"
                      aria-label={`放大查看 ${card.name}`}
                      data-testid={`search-zoom-${cand.searchRef}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onZoomCard?.(card);
                      }}
                    >
                      <UiIcon name="search" size={12} strokeWidth={2.4} />
                    </button>
                  </div>
                ) : (
                  <button type="button" onClick={() => handleLookTopClick(cand.searchRef)}>
                    {cand.fallbackLabel}
                  </button>
                )}
                <span
                  className={`look-top-tag ${picked ? "picked" : otherPicked ? "bottom" : ""}`.trim()}
                >
                  {picked ? "加入手牌" : otherPicked ? remainder : (card?.name ?? "")}
                </span>
              </div>
            );
          })}
        </div>
        <LookTopActions
          {...{
            chooseDiscard,
            validCount,
            candidates,
            selectedStrings,
            maxAllowed,
            extra,
            remainder,
            onSubmitDecision,
          }}
        />
      </div>
    </div>
  );
}

function destinationLabel(filterDesc: string | undefined) {
  if (filterDesc === "look_lost") return "放入放逐区";
  if (filterDesc === "look_discard") return "放入弃牌区";
  return "放回牌库底";
}

function LookTopActions({
  chooseDiscard,
  validCount,
  candidates,
  selectedStrings,
  maxAllowed,
  extra,
  remainder,
  onSubmitDecision,
}: Pick<LookTopPromptModalProps, "candidates" | "selectedStrings" | "onSubmitDecision"> & {
  chooseDiscard: boolean;
  validCount: boolean;
  maxAllowed: number;
  extra: boolean;
  remainder: string;
}) {
  if (chooseDiscard)
    return (
      <div>
        <button
          type="button"
          data-testid="look-top-confirm-btn"
          disabled={!candidates.length}
          className="prompt-primary-btn full"
          onClick={() =>
            onSubmitDecision({ kind: "select_cards", cards: [candidates[0]!.searchRef] })
          }
        >
          加入手牌
        </button>
        <button
          type="button"
          data-testid="look-top-discard-draw-btn"
          className="prompt-primary-btn full"
          onClick={() => onSubmitDecision({ kind: "select_cards", cards: [] })}
        >
          弃置并补抽 1 张
        </button>
      </div>
    );
  return (
    <button
      type="button"
      data-testid="look-top-confirm-btn"
      disabled={!validCount}
      onClick={() => onSubmitDecision({ kind: "select_cards", cards: selectedStrings })}
      className="prompt-primary-btn full"
    >
      {validCount
        ? "确认加入手牌" + (extra ? `（其余${remainder}）` : "")
        : `已选 ${selectedStrings.length}/${maxAllowed} 张`}
    </button>
  );
}
