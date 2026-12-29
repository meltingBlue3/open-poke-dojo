import type { ReactNode, RefObject } from "react";
import type { Decision, PlayerPrompt, SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import { bindHorizontalWheel, CardFace, type CardPresentation } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../../utils/battleHud";
import { PromoteFallback, TargetFallback, AllocateFallback } from "./GenericPromptFallbacks";
import { OrderPrompt } from "./OrderPrompt";
import { presentationReason } from "../presentation";
import { genericOptionLabel, promptSubtitle } from "./promptShared";

export interface GenericPromptModalProps {
  prompt: PlayerPrompt;
  seat: SeatId;
  envelope: BattleViewEnvelope;
  catalog: BattleCatalog;
  isMobile: boolean;
  animationSpeed: "standard" | "fast";
  dialogRef: RefObject<HTMLDivElement | null>;
  selectedNumbers: number[];
  allocations: number[];
  orderedOptions: number[];
  peekButton: ReactNode;
  onChangeSelectedNumbers: (updater: (prev: number[]) => number[]) => void;
  onChangeAllocations: (updater: (prev: number[]) => number[]) => void;
  onMoveOrderItem: (index: number, delta: -1 | 1) => void;
  onZoomCard?: ((card: CardPresentation) => void) | undefined;
  onSubmitDecision: (decision: Decision) => void;
}

function ProvisionalCoinBadge({ isHeads, index }: { isHeads: boolean; index: number }) {
  return (
    <div
      className={`provisional-coin ${isHeads ? "heads" : "tails"}`}
      data-testid={`provisional-coin-${index}`}
      data-coin-face={isHeads ? "heads" : "tails"}
      aria-label={isHeads ? "正面" : "反面"}
    >
      <svg viewBox="0 0 48 48" width="44" height="44" aria-hidden="true">
        <circle
          cx="24"
          cy="24"
          r="21"
          fill={isHeads ? "#ffc93c" : "#475569"}
          stroke="#ffffff"
          strokeWidth="2.5"
        />
        <circle
          cx="24"
          cy="24"
          r="17"
          fill="none"
          stroke={isHeads ? "#b47808" : "#cbd5e1"}
          strokeWidth="1.2"
          strokeDasharray="2.5 2.5"
        />
        {isHeads ? (
          <>
            <path d="M12 24A12 12 0 0 1 36 24Z" fill="#e04f33" />
            <path d="M12 24A12 12 0 0 0 36 24Z" fill="#ffffff" />
            <line x1="11.5" y1="24" x2="36.5" y2="24" stroke="#1b2a4a" strokeWidth="2.4" />
            <circle cx="24" cy="24" r="4" fill="#ffffff" stroke="#1b2a4a" strokeWidth="2" />
          </>
        ) : (
          <>
            <polygon
              points="24,11 35,24 24,37 13,24"
              fill="none"
              stroke="#e2e8f0"
              strokeWidth="2.2"
            />
            <polygon points="24,17 30,24 24,31 18,24" fill="#1e293b" />
            <circle cx="24" cy="24" r="2.6" fill="#e2e8f0" />
          </>
        )}
      </svg>
      <span>{isHeads ? "正面" : "反面"}</span>
    </div>
  );
}

export function GenericPromptModal(props: GenericPromptModalProps) {
  const { prompt, seat, envelope, animationSpeed, dialogRef, peekButton } = props;
  if (prompt.kind === "promote") return <PromoteFallback {...props} />;
  if (prompt.kind === "select_target") return <TargetFallback {...props} />;
  if (prompt.kind === "allocate_counters") return <AllocateFallback {...props} />;
  const reason = presentationReason(prompt, envelope);
  const selfPlayer = envelope.view.players[seat];

  const subtitle = promptSubtitle(prompt, reason, selfPlayer.bench.length);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="效果裁定与选择"
      data-testid="generic-prompt-modal"
      data-anim={animationSpeed}
      className="prompt-scrim"
    >
      <div ref={dialogRef} tabIndex={-1} className="prompt-card generic-dialog">
        <div className="prompt-modal-hd">
          <h3 className="prompt-title">
            {prompt.kind === "rps"
              ? "猜拳裁定"
              : prompt.kind === "overflow"
                ? `场上超出上限，请选择 ${prompt.exact ?? 1} 项弃置`
                : prompt.kind === "choose_order"
                  ? prompt.candidates
                    ? "重排牌库顶"
                    : "调整结算顺序"
                  : "选择结算选项"}
          </h3>
          {peekButton}
        </div>
        {subtitle && <p className="prompt-subtitle">{subtitle}</p>}

        <PromptPreview {...props} />

        <PromptCommands {...props} />
      </div>
    </div>
  );
}

function PromptPreview({ envelope, catalog, onZoomCard }: GenericPromptModalProps) {
  const viewingCards = envelope.view.viewing ?? null;
  const provisionalCoins = envelope.view.provisionalCoins ?? null;
  const headsCount = provisionalCoins ? provisionalCoins.filter(Boolean).length : 0;
  return (
    <>
      {viewingCards && viewingCards.length > 0 && (
        <div className="prompt-viewing-wrap">
          <div className="prompt-section-label blue">
            当前公开检视的手牌 ({viewingCards.length})
          </div>
          <div ref={bindHorizontalWheel} className="prompt-viewing-row">
            {viewingCards.map((pid, idx) => {
              const c = catalog[pid];
              if (!c) return null;
              return (
                <CardFace
                  key={`${pid}-${idx}`}
                  card={c}
                  width={68}
                  density="micro"
                  onClick={() => onZoomCard?.(c)}
                />
              );
            })}
          </div>
        </div>
      )}

      {provisionalCoins && provisionalCoins.length > 0 && (
        <div className="provisional-coins-stage" data-testid="provisional-coins-stage">
          <div className="provisional-coins-row">
            {provisionalCoins.map((isHeads, idx) => (
              <ProvisionalCoinBadge key={idx} isHeads={isHeads} index={idx} />
            ))}
          </div>
          <div className="provisional-coins-summary">
            共 {provisionalCoins.length} 枚 · {headsCount} 正 /{" "}
            {provisionalCoins.length - headsCount} 反
          </div>
        </div>
      )}
    </>
  );
}

function PromptCommands({
  prompt,
  seat,
  envelope,
  catalog,
  selectedNumbers,
  orderedOptions,
  onChangeSelectedNumbers,
  onMoveOrderItem,
  onZoomCard,
  onSubmitDecision,
}: GenericPromptModalProps) {
  const selfPlayer = envelope.view.players[seat];
  const reason = presentationReason(prompt, envelope);
  const stadiumName = envelope.view.stadium
    ? catalog[envelope.view.stadium.print]?.name
    : undefined;
  return (
    <>
      {prompt.kind === "rps" ? (
        <div className="prompt-rps-grid">
          {(
            [
              { sign: "rock", label: "石头" },
              { sign: "paper", label: "布" },
              { sign: "scissors", label: "剪刀" },
            ] as const
          ).map((item) => (
            <button
              key={item.sign}
              type="button"
              onClick={() => onSubmitDecision({ kind: "rps", sign: item.sign })}
              className="prompt-rps-btn"
            >
              {item.label}
            </button>
          ))}
        </div>
      ) : prompt.kind === "overflow" ? (
        <div className="prompt-option-col">
          <div className="prompt-overflow-wrap">
            {prompt.options.map((opt) => {
              const idx = Number(opt);
              const picked = selectedNumbers.includes(idx);
              const benchMon =
                prompt.overflow?.kind === "bench" ? selfPlayer.bench[idx] : undefined;
              const label =
                benchMon && !("faceDown" in benchMon)
                  ? `备战 #${idx + 1} · ${catalog[benchMon.print]?.name ?? "宝可梦"}`
                  : `位置 #${idx + 1}`;
              return (
                <button
                  key={idx}
                  type="button"
                  onClick={() =>
                    onChangeSelectedNumbers((prev) =>
                      prev.includes(idx) ? prev.filter((n) => n !== idx) : [...prev, idx],
                    )
                  }
                  className={`prompt-overflow-chip ${picked ? "picked" : ""}`.trim()}
                >
                  {label}
                </button>
              );
            })}
          </div>
          <button
            type="button"
            disabled={selectedNumbers.length !== (prompt.exact ?? 1)}
            onClick={() => onSubmitDecision({ kind: "overflow", indices: selectedNumbers })}
            className="prompt-primary-btn full"
          >
            确认弃置 ({selectedNumbers.length}/{prompt.exact ?? 1})
          </button>
        </div>
      ) : prompt.kind === "choose_order" ? (
        <OrderPrompt
          prompt={prompt}
          sources={envelope.view.promptMeta?.orderSources}
          options={orderedOptions}
          catalog={catalog}
          onMove={onMoveOrderItem}
          onZoom={onZoomCard}
          onSubmit={onSubmitDecision}
        />
      ) : (
        <div className="prompt-option-col">
          {prompt.options.map((opt, idx) => (
            <button
              key={`${String(opt)}-${idx}`}
              type="button"
              onClick={() =>
                onSubmitDecision(
                  prompt.kind === "resolve"
                    ? { kind: "resolve", index: idx }
                    : {
                        kind: "choose_option",
                        option: typeof opt === "number" ? opt : Number(opt) || idx,
                      },
                )
              }
              className="prompt-option-btn"
            >
              {genericOptionLabel(prompt, opt, idx, reason, stadiumName)}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
