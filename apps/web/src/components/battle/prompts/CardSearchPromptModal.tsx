import type { ReactNode, RefObject } from "react";
import type { Decision, PlayerPrompt } from "@open-poke-dojo/engine";
import { CardFace, UiIcon, type CardPresentation } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../../utils/battleHud";
import type { BattlePlayerView } from "../battleTypes";
import { selectionLabels } from "./promptShared";

export interface CardSearchCandidate {
  searchRef: string;
  print: number | null;
  fallbackLabel: string;
}

export interface CardSearchPromptModalProps {
  prompt: PlayerPrompt;
  selfPlayer: BattlePlayerView;
  catalog: BattleCatalog;
  isMobile: boolean;
  dialogRef: RefObject<HTMLDivElement | null>;
  search: string;
  category: string;
  selectedStrings: string[];
  candidates: CardSearchCandidate[];
  peekButton: ReactNode;
  onChangeSearch: (v: string) => void;
  onChangeCategory: (v: string) => void;
  onToggleRef: (ref: string) => void;
  onZoomCard?: ((card: CardPresentation) => void) | undefined;
  onSubmitDecision: (decision: Decision) => void;
}

export function CardSearchPromptModal({
  prompt,
  selfPlayer,
  catalog,
  isMobile,
  dialogRef,
  search,
  category,
  selectedStrings,
  candidates,
  peekButton,
  onChangeSearch,
  onChangeCategory,
  onToggleRef,
  onZoomCard,
  onSubmitDecision,
}: CardSearchPromptModalProps) {
  const minReq = prompt.exact ?? prompt.min ?? 0;
  const maxAllowed = prompt.exact ?? prompt.max;
  const validCount = selectedStrings.length >= minReq && selectedStrings.length <= maxAllowed;

  if (prompt.zone === "hand" && !prompt.candidates) {
    const hand = selfPlayer.hand ?? [];
    const legalSet = new Set(prompt.options.map(String));
    return (
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="false"
        aria-label="选择手牌"
        data-testid="hand-discard-tray"
        className="prompt-hand-tray"
      >
        <div className={`prompt-hand-tray-hd ${isMobile ? "mobile" : ""}`.trim()}>
          <div className="prompt-hand-tray-title">
            请选择手牌（已选 {selectedStrings.length} / {maxAllowed}）
          </div>
          <div className="prompt-hd-actions">
            {peekButton}
            <button
              type="button"
              data-testid="hand-tray-confirm-btn"
              disabled={!validCount}
              onClick={() => onSubmitDecision({ kind: "select_cards", cards: selectedStrings })}
              className="prompt-primary-btn compact"
            >
              确认选择
            </button>
          </div>
        </div>
        <div className={`prompt-hand-tray-scroll ${isMobile ? "mobile" : ""}`.trim()}>
          <div className={`prompt-hand-tray-list ${isMobile ? "mobile" : ""}`.trim()}>
            {hand.map((item) => {
              const card = catalog[item.print];
              if (!card) return null;
              const legal = legalSet.has(item.ref);
              const picked = selectedStrings.includes(item.ref);
              return (
                <div
                  key={item.ref}
                  className={`prompt-hand-tray-item ${isMobile ? "mobile" : ""}`.trim()}
                >
                  <CardFace
                    card={card}
                    width="100%"
                    density="compact"
                    selected={picked}
                    dimmed={!legal}
                    onClick={legal ? () => onToggleRef(item.ref) : () => onZoomCard?.(card)}
                  />
                  {legal && (
                    <button
                      type="button"
                      className="pzoom"
                      aria-label={`放大查看 ${card.name}`}
                      data-testid={`search-zoom-${item.ref}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        onZoomCard?.(card);
                      }}
                    >
                      <UiIcon name="search" size={12} strokeWidth={2.4} />
                    </button>
                  )}
                  {picked && <span className="prompt-picked-badge">已选</span>}
                </div>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  const { title, confirm } = selectionLabels(prompt);
  const legalRefs = new Set(prompt.options.map(String));
  const usedBuckets = new Set(
    prompt.candidates
      ?.filter((c) => c.bucket && selectedStrings.includes(c.searchRef))
      .map((c) => c.bucket),
  );
  for (const c of prompt.candidates ?? []) {
    if (c.bucket && usedBuckets.has(c.bucket) && !selectedStrings.includes(c.searchRef)) {
      legalRefs.delete(c.searchRef);
    }
  }
  const visible = candidates.filter((c) => {
    const card = c.print === null ? undefined : catalog[c.print];
    return (
      (category === "all" || card?.category === category) &&
      (card?.name ?? c.fallbackLabel).includes(search.trim())
    );
  });
  const selectableList = visible.filter((c) => legalRefs.has(c.searchRef));
  const readonlyList = visible.filter((c) => !legalRefs.has(c.searchRef));

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-testid="deck-search-modal"
      className="prompt-scrim"
    >
      <div ref={dialogRef} tabIndex={-1} className="prompt-card search-dialog">
        <div className="prompt-search-hd">
          <div>
            <h3 className="prompt-title">
              {title}（可选 {minReq === maxAllowed ? maxAllowed : `${minReq}–${maxAllowed}`} 张）
            </h3>
            <div className="prompt-search-meta">
              已选 {selectedStrings.length} 张 ·{" "}
              {prompt.filterDesc === "one_per_category" ? "每类最多选 1 张" : "确认后将自动结算"}
            </div>
          </div>
          <div className="prompt-hd-actions">
            {peekButton}
            <button
              type="button"
              data-testid="deck-search-confirm-btn"
              disabled={!validCount}
              onClick={() => onSubmitDecision({ kind: "select_cards", cards: selectedStrings })}
              className="prompt-primary-btn search-confirm"
            >
              {confirm}
            </button>
          </div>
        </div>
        <div className="prompt-search-body">
          <div className="search-tools">
            <input
              aria-label="搜索候选卡牌"
              placeholder="搜索卡名"
              value={search}
              onChange={(e) => onChangeSearch(e.target.value)}
            />
            {["all", "pokemon", "trainer", "energy"].map((id, i) => (
              <button
                key={id}
                type="button"
                aria-pressed={category === id}
                onClick={() => onChangeCategory(id)}
              >
                {["全部", "宝可梦", "训练家", "能量"][i]}
              </button>
            ))}
          </div>
          <div>
            <div className="prompt-section-label mint">
              符合条件的可选卡牌 ({selectableList.length})
            </div>
            <div className={`prompt-card-grid ${isMobile ? "mobile" : ""}`.trim()}>
              {selectableList.map((cand) => {
                const card = cand.print !== null ? catalog[cand.print] : undefined;
                const picked = selectedStrings.includes(cand.searchRef);
                if (!card) {
                  return (
                    <button
                      key={cand.searchRef}
                      type="button"
                      onClick={() => onToggleRef(cand.searchRef)}
                      className={`prompt-fallback-btn ${picked ? "picked" : ""}`.trim()}
                    >
                      {cand.fallbackLabel}
                    </button>
                  );
                }
                return (
                  <div key={cand.searchRef} className="search-card-tile">
                    <CardFace
                      card={card}
                      width="100%"
                      density="compact"
                      playable={!picked}
                      selected={picked}
                      onClick={() => onToggleRef(cand.searchRef)}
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
                );
              })}
            </div>
          </div>
          {readonlyList.length > 0 && (
            <div className="prompt-readonly-section">
              <div className="prompt-section-label muted">其他区域卡牌（只读 · 点击放大）</div>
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
