import { useState, type ReactNode, type RefObject } from "react";
import type { Decision, PlayerPrompt } from "@open-poke-dojo/engine";
import { Button, CardFace, CardBackSvg, UiIcon } from "@open-poke-dojo/ui";
import styles from "./prizeFlip.module.css";

import type { BattleCatalog } from "../../../utils/battleHud";
export interface PrizePromptModalProps {
  prompt: PlayerPrompt;
  prizeAction?: "reveal" | "discard" | "swap_deck_top" | undefined;
  prizes: readonly boolean[];
  faceUpPrizes?: readonly (string | null)[] | undefined;
  catalog: BattleCatalog;
  cardBackId: string;
  animationSpeed: "standard" | "fast";
  dialogRef: RefObject<HTMLDivElement | null>;
  selectedNumbers: number[];
  onChangeSelected: (updater: (prev: number[]) => number[]) => void;
  peekButton: ReactNode;
  onSubmitDecision: (decision: Decision) => void;
}

function PrizeFlip({
  card,
  cardBackId,
  selectable,
  pickOrder,
}: {
  card: BattleCatalog[string] | undefined;
  cardBackId: string;
  selectable: boolean;
  pickOrder: number;
}) {
  return (
    <div className={styles.inner} data-prize-flip>
      <div className={styles.front}>
        {card ? (
          <CardFace card={card} width="100%" density="compact" />
        ) : (
          <CardBackSvg backId={cardBackId} width="100%" highlighted={selectable} />
        )}
      </div>
      {/* The selection back is a receipt. Only a projected face can reveal a prize. */}
      <div className={styles.back} aria-hidden="true">
        <UiIcon name="check" size={24} />
        {pickOrder >= 0 && <span className={styles.order}>#{pickOrder + 1}</span>}
      </div>
    </div>
  );
}

export function PrizePromptModal({
  prompt,
  prizeAction,
  prizes,
  faceUpPrizes,
  catalog,
  cardBackId,
  animationSpeed,
  dialogRef,
  selectedNumbers,
  onChangeSelected,
  peekButton,
  onSubmitDecision,
}: PrizePromptModalProps) {
  const [lastPickedSlot, setLastPickedSlot] = useState<number | null>(null);
  const exact = prompt.exact ?? 1;
  const legalSlots = new Set(prompt.options.map(Number));

  const toggleSlot = (slot: number) => {
    if (!legalSlots.has(slot)) return;
    setLastPickedSlot(slot);
    if (exact === 1) {
      onSubmitDecision(
        prompt.kind === "choose_option"
          ? { kind: "choose_option", option: slot }
          : { kind: "prize", slots: [slot] },
      );
      return;
    }
    onChangeSelected((prev) =>
      prev.includes(slot)
        ? prev.filter((n) => n !== slot)
        : prev.length < exact
          ? [...prev, slot]
          : prev,
    );
  };

  const reveal = prizeAction === "reveal",
    discard = prizeAction === "discard",
    swap = prizeAction === "swap_deck_top";
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="选择奖赏卡"
      data-testid="prize-picker-modal"
      data-anim={animationSpeed}
      data-taking={!prizeAction || undefined}
      className={"prompt-scrim " + styles.scrim}
    >
      <div ref={dialogRef} tabIndex={-1} className={"prompt-card " + styles.dialog}>
        <div className="prompt-modal-hd center">
          <h3 className="prompt-title">
            {reveal
              ? "公开一张反面奖赏卡"
              : discard
                ? "弃置一张奖赏卡"
                : swap
                  ? "选择对手一张背面奖赏卡"
                  : `翻开奖赏卡（需选择 ${exact} 张）`}
          </h3>
          {peekButton}
        </div>
        <p className="prompt-subtitle">
          {reveal
            ? "翻开的卡将保持正面朝上。"
            : discard
              ? "若选中能量，选择己方宝可梦进行附着。"
              : swap
                ? "与对手牌库最上方的卡互换，两张卡均保持背面。"
                : "点击闪烁金光的奖赏卡槽位收入手牌"}
        </p>
        <div className={styles.grid}>
          {prizes.map((hasCard, slot) => {
            const selectable = hasCard && legalSlots.has(slot);
            const pickOrder = selectedNumbers.indexOf(slot);
            const picked = pickOrder >= 0;
            const justPicked = lastPickedSlot === slot && (picked || exact === 1);
            return (
              <button
                key={slot}
                type="button"
                data-testid={`prize-slot-btn-${slot}`}
                data-prize-choice={slot}
                aria-label={`奖赏卡 ${slot + 1}`}
                aria-pressed={picked || justPicked}
                disabled={!selectable}
                onClick={() => toggleSlot(slot)}
                className={styles.slot}
                data-empty={!hasCard || undefined}
              >
                {hasCard ? (
                  <PrizeFlip
                    card={catalog[faceUpPrizes?.[slot] ?? ""]}
                    cardBackId={cardBackId}
                    selectable={selectable}
                    pickOrder={pickOrder}
                  />
                ) : (
                  <div className={styles.gone} />
                )}
              </button>
            );
          })}
        </div>
        {exact > 1 && (
          <Button
            intent="primary"
            fullWidth
            data-testid="confirm-prize-btn"
            disabled={selectedNumbers.length !== exact}
            onClick={() => onSubmitDecision({ kind: "prize", slots: selectedNumbers })}
            className={styles.confirmBtn}
          >
            确认收入 {selectedNumbers.length} / {exact} 张
          </Button>
        )}
      </div>
    </div>
  );
}
