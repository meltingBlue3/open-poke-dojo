import { useCallback, useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { Decision, PlayerPrompt } from "@open-poke-dojo/engine";
import {
  bindHorizontalWheel,
  Button,
  CardFace,
  UiIcon,
  type CardPresentation,
} from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../../utils/battleHud";
import type { BattlePlayerView } from "../battleTypes";
import styles from "./HandDiscardTray.module.css";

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

export interface HandDiscardTrayProps {
  prompt: PlayerPrompt;
  sourceName?: string | undefined;
  selfPlayer: BattlePlayerView;
  catalog: BattleCatalog;
  isMobile: boolean;
  dialogRef: RefObject<HTMLDivElement | null>;
  selectedStrings: string[];
  maxAllowed: number;
  validCount: boolean;
  peekButton: ReactNode;
  onToggleRef: (ref: string) => void;
  onZoomCard?: ((card: CardPresentation) => void) | undefined;
  onSubmitDecision: (decision: Decision) => void;
}

function HandTrayCardItem({
  cardRef,
  card,
  legal,
  picked,
  isMobile,
  onToggleRef,
  onZoomCard,
}: {
  cardRef: string;
  card: CardPresentation;
  legal: boolean;
  picked: boolean;
  isMobile: boolean;
  onToggleRef: (ref: string) => void;
  onZoomCard?: ((card: CardPresentation) => void) | undefined;
}) {
  return (
    <div
      className={`prompt-hand-tray-item ${isMobile ? "mobile" : ""} ${picked ? "is-picked" : ""}`.trim()}
    >
      <CardFace
        card={card}
        width="100%"
        density="compact"
        selected={picked}
        dimmed={!legal}
        onClick={legal ? () => onToggleRef(cardRef) : () => onZoomCard?.(card)}
      />
      {legal && (
        <button
          type="button"
          className="pzoom"
          aria-label={`放大查看 ${card.name}`}
          data-testid={`search-zoom-${cardRef}`}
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
}

export function HandDiscardTray({
  prompt,
  sourceName,
  selfPlayer,
  catalog,
  isMobile,
  dialogRef,
  selectedStrings,
  maxAllowed,
  validCount,
  peekButton,
  onToggleRef,
  onZoomCard,
  onSubmitDecision,
}: HandDiscardTrayProps) {
  const hand = selfPlayer.hand ?? [];
  const legalSet = new Set(prompt.options.map(String));
  const tray = handTrayLabels(prompt.filterDesc);
  const fullTitle = sourceName ? `${sourceName} · ${tray.title}` : tray.title;
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [fadeState, setFadeState] = useState({ left: false, right: false });

  const syncScrollFade = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const left = el.scrollLeft > 4;
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setFadeState((prev) => (prev.left === left && prev.right === right ? prev : { left, right }));
  }, []);

  useEffect(() => {
    syncScrollFade();
    const el = scrollRef.current;
    if (!el) return;
    const unbindWheel = bindHorizontalWheel(el);
    if (typeof ResizeObserver === "undefined") return unbindWheel;
    const ro = new ResizeObserver(syncScrollFade);
    ro.observe(el);
    return () => {
      unbindWheel?.();
      ro.disconnect();
    };
  }, [syncScrollFade, hand.length, isMobile]);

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
          <div className="prompt-hand-tray-heading">
            <span className="prompt-hand-tray-name">{fullTitle}</span>
            <span
              className={`prompt-hand-tray-count ${validCount ? "is-ready" : ""}`.trim()}
              data-testid="hand-tray-count-pill"
            >
              已选 {selectedStrings.length} / {maxAllowed}
            </span>
          </div>
          {tray.hint && <span className="prompt-hand-tray-hint">{tray.hint}</span>}
        </div>
        <div className="prompt-hd-actions">
          {peekButton}
          <Button
            intent="primary"
            size="sm"
            data-testid="hand-tray-confirm-btn"
            disabled={!validCount}
            onClick={() => onSubmitDecision({ kind: "select_cards", cards: selectedStrings })}
            className={styles.confirmBtn}
          >
            {tray.confirm}
          </Button>
        </div>
      </div>
      <div
        className={`prompt-hand-tray-scroll-wrap ${fadeState.left ? "has-fade-left" : ""} ${fadeState.right ? "has-fade-right" : ""}`.trim()}
      >
        <div
          ref={scrollRef}
          onScroll={syncScrollFade}
          className={`prompt-hand-tray-scroll ${isMobile ? "mobile" : ""}`.trim()}
        >
          <div className={`prompt-hand-tray-list ${isMobile ? "mobile" : ""}`.trim()}>
            {hand.map((item) => {
              const card = catalog[item.print];
              if (!card) return null;
              return (
                <HandTrayCardItem
                  key={item.ref}
                  cardRef={item.ref}
                  card={card}
                  legal={legalSet.has(item.ref)}
                  picked={selectedStrings.includes(item.ref)}
                  isMobile={isMobile}
                  onToggleRef={onToggleRef}
                  onZoomCard={onZoomCard}
                />
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
}
