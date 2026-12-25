import type { ReactNode, RefObject } from "react";
import type { Decision, PlayerPrompt } from "@open-poke-dojo/engine";
import { fitsCardSelection } from "@open-poke-dojo/engine";
import { CardFace, UiIcon, type CardPresentation } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../../utils/battleHud";
import type { BattlePlayerView } from "../battleTypes";
import { selectionLabels } from "./promptShared";

export interface CardSearchCandidate {
  searchRef: string;
  print: number | null;
  fallbackLabel: string;
  caption?: string;
}

function selectionHint(p: PlayerPrompt, selected: string[]) {
  if (p.requiredCardGroup)
    return `至少选择 ${p.requiredCardGroup.min} 张只能附于当前宝可梦的能量，确保其余能量可分配给另一只宝可梦`;
  if (p.requiredUnits) {
    const units = selected.reduce(
      (sum, ref) => sum + (p.candidates?.find((c) => c.searchRef === ref)?.units ?? 0),
      0,
    );
    return `${units}/${p.requiredUnits} 个能量`;
  }
  if (p.filterDesc === "look_trainer") return "展示所选训练家，其余卡牌洗回牌库";
  if (p.filterDesc === "exchange_prize")
    return p.options.length ? "仅自己可见，可选 1 张基础宝可梦" : "没有基础宝可梦，仅重洗奖赏卡";
  if (p.filterDesc === "attach_top_energy") return "其余加入手牌";
  if (p.filterDesc === "attach_top_energy_shuffle") return "其余洗回牌库";
  if (p.filterDesc === "search_deck_top") return "展示所选牌，洗切余牌后置于牌库顶";
  if (p.filterDesc === "attach_distinct_energy" || p.filterDesc === "distinct_pokemon_types")
    return "每种属性最多 1 张";
  if (p.filterDesc === "tag_team") return "可选择联手宝可梦或联手支援者";
  if (p.filterDesc === "move_basic_energy") return "先选出能量，再选择接收宝可梦";
  if (p.filterDesc === "one_per_category") return "每类最多选 1 张";
  const limits = new Map<string, number>();
  for (const { bucket, bucketLimit } of p.candidates ?? [])
    if (bucket && bucketLimit) limits.set(bucket, bucketLimit);
  if (limits.size)
    return Array.from(
      limits,
      ([bucket, n]) =>
        `${bucket === "pokemon" ? "宝可梦" : bucket === "basic_energy" ? "基本能量" : "训练家"}最多 ${n} 张`,
    ).join("，");
  return "确认后将自动结算";
}

function handTrayLabels(filterDesc: string | undefined) {
  switch (filterDesc) {
    case "lost_cost":
      return {
        title: "放逐手牌",
        confirm: "确认放逐",
        hint: "所选手牌将放入放逐区",
      };
    case "item_cost":
      return {
        title: "弃置物品（费用）",
        confirm: "确认弃置",
        hint: "所选物品将放入弃牌堆",
      };
    case "fire_energy_cost":
      return { title: "弃置火能量", confirm: "确认弃置", hint: "从手牌中选择 1 张火能量" };
    case "energy_cost":
      return {
        title: "弃置能量",
        confirm: "确认弃置",
        hint: "所选能量将放入弃牌堆",
      };
    case "discard_cost":
      return {
        title: "弃置手牌（费用）",
        confirm: "确认弃置",
        hint: "所选手牌将作为费用放入弃牌堆",
      };
    case "discard_hand_cards":
      return {
        title: "弃置手牌",
        confirm: "确认弃置",
        hint: "所选手牌将放入弃牌堆",
      };
    case "return_pokemon_cost":
      return {
        title: "选择要放回牌库的宝可梦",
        confirm: "放回牌库",
        hint: "展示所选宝可梦，然后放回牌库",
      };
    case "swap_hand_deck_top":
      return {
        title: "与牌库顶互换",
        confirm: "确认互换",
        hint: "将所选手牌放回牌库顶，并抽原牌库顶 1 张",
      };
    default:
      return {
        title: "请选择手牌",
        confirm: "确认选择",
        hint: "",
      };
  }
}

export interface CardSearchPromptModalProps {
  prompt: PlayerPrompt;
  sourceName?: string | undefined;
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
  sourceName,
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
  const validCount = fitsCardSelection(prompt, selectedStrings);

  if (prompt.zone === "hand" && !prompt.candidates) {
    const hand = selfPlayer.hand ?? [];
    const legalSet = new Set(prompt.options.map(String));
    const tray = handTrayLabels(prompt.filterDesc);
    const fullTitle = sourceName ? `${sourceName} · ${tray.title}` : tray.title;
    return (
      <div
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="false"
        aria-label={fullTitle}
        data-testid="hand-discard-tray"
        className="prompt-hand-tray"
      >
        <div className={`prompt-hand-tray-hd ${isMobile ? "mobile" : ""}`.trim()}>
          <div className="prompt-hand-tray-title">
            <span>
              {fullTitle}（已选 {selectedStrings.length} / {maxAllowed}）
            </span>
            {tray.hint && <span className="prompt-hand-tray-hint">{tray.hint}</span>}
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
              {tray.confirm}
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
  for (const c of prompt.candidates ?? []) {
    if (
      (c.bucket || c.units) &&
      !selectedStrings.includes(c.searchRef) &&
      !fitsCardSelection(prompt, [...selectedStrings, c.searchRef], true)
    ) {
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
      data-filter={prompt.filterDesc}
      className="prompt-scrim"
    >
      <div ref={dialogRef} tabIndex={-1} className="prompt-card search-dialog">
        <div className="prompt-search-hd">
          <div>
            <h3 className="prompt-title">
              {title}（可选 {minReq === maxAllowed ? maxAllowed : `${minReq}–${maxAllowed}`} 张）
            </h3>
            <div className="prompt-search-meta">
              已选 {selectedStrings.length} 张 · {selectionHint(prompt, selectedStrings)}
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
              {prompt.zone === "prizes" && !selectedStrings.length ? "仅重洗" : confirm}
            </button>
          </div>
        </div>
        <div className="prompt-search-body">
          {candidates.length > 6 && (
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
          )}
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
                    {cand.caption && <div className="prompt-card-caption">{cand.caption}</div>}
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
              <div className="prompt-section-label muted">其他卡牌（只读 · 点击放大）</div>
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
