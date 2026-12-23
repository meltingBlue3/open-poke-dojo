import type { ReactNode, RefObject } from "react";
import type { Decision, PlayerPrompt, SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import { CardFace, UiIcon, type CardPresentation } from "@open-poke-dojo/ui";
import { buildHudFromProjectedEntity, type BattleCatalog } from "../../../utils/battleHud";
import { REASON_LABELS, resolveTargetLabel } from "./promptShared";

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

export function GenericPromptModal({
  prompt,
  seat,
  envelope,
  catalog,
  isMobile,
  animationSpeed,
  dialogRef,
  selectedNumbers,
  allocations,
  orderedOptions,
  peekButton,
  onChangeSelectedNumbers,
  onChangeAllocations,
  onMoveOrderItem,
  onZoomCard,
  onSubmitDecision,
}: GenericPromptModalProps) {
  const selfPlayer = envelope.view.players[seat];

  // Standalone fallback: Promote modal (when boardDirectHandled === false)
  if (prompt.kind === "promote") {
    const legalBench = new Set(prompt.options.map(Number));
    const toolsSuppressed = Boolean(envelope.view.stadium?.toolsSuppressed);
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="选择备战宝可梦上场"
        data-testid="promote-modal"
        className="prompt-scrim"
      >
        <div ref={dialogRef} tabIndex={-1} className="prompt-card promote-dialog">
          <h3 className="prompt-title center">选择 1 只备战宝可梦推上战斗场</h3>
          <div className="prompt-promote-row">
            {selfPlayer.bench.map((mon, idx) => {
              if ("faceDown" in mon || !legalBench.has(idx)) return null;
              const entry = catalog[mon.print];
              if (!entry) return null;
              return (
                <CardFace
                  key={idx}
                  card={entry}
                  width={isMobile ? 84 : 112}
                  density="compact"
                  validTarget
                  hud={buildHudFromProjectedEntity(catalog, mon, false, toolsSuppressed)}
                  onClick={() => onSubmitDecision({ kind: "promote", bench: idx })}
                />
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // Standalone fallback: Select Target modal
  if (prompt.kind === "select_target") {
    const title = (prompt.reason && REASON_LABELS[prompt.reason]) || "选择效果目标";
    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        data-testid="select-target-modal"
        className="prompt-scrim"
      >
        <div ref={dialogRef} tabIndex={-1} className="prompt-card generic-dialog">
          <h3 className="prompt-title">{title}</h3>
          <div className="prompt-option-col">
            {prompt.options.map((opt) => {
              const target = String(opt);
              return (
                <button
                  key={target}
                  type="button"
                  onClick={() => onSubmitDecision({ kind: "select_target", target })}
                  className="prompt-option-btn"
                >
                  {resolveTargetLabel(catalog, target, seat, envelope, false)}
                </button>
              );
            })}
          </div>
        </div>
      </div>
    );
  }

  // Standalone fallback: Allocate Counters modal
  if (prompt.kind === "allocate_counters") {
    const total = prompt.total ?? 1;
    const used = allocations.reduce((a, b) => a + b, 0);
    const increment = prompt.fixedPerTarget ?? 1;
    const ready =
      allocations.length === prompt.options.length &&
      (used === total || (prompt.allowZero && used < total));
    const full = (index: number) =>
      used + increment > total ||
      (allocations[index] ?? 0) + increment > (prompt.maxPerTarget ?? total);
    return (
      <div role="dialog" aria-modal="true" aria-label="分配伤害指示物" className="prompt-scrim">
        <div ref={dialogRef} tabIndex={-1} className="prompt-card generic-dialog">
          <h3 className="prompt-title">
            分配伤害指示物（已分配 {used} / {total}）
          </h3>
          {prompt.maxPerTarget && (
            <p className="prompt-subtitle">
              {prompt.fixedPerTarget ? "每只选中目标固定" : "每只最多"} {prompt.maxPerTarget} 个
              {prompt.allowZero ? "，可跳过" : ""}
            </p>
          )}
          <div className="prompt-option-col">
            {prompt.options.map((opt, idx) => (
              <div key={String(opt)} className="prompt-alloc-row">
                <span>{resolveTargetLabel(catalog, String(opt), seat, envelope, true)}</span>
                <div className="prompt-alloc-ctl">
                  <button
                    type="button"
                    aria-label="减少伤害指示物"
                    onClick={() =>
                      onChangeAllocations((prev) =>
                        prev.map((v, i) => (i === idx ? Math.max(0, v - increment) : v)),
                      )
                    }
                  >
                    <UiIcon name="minus" size={14} />
                  </button>
                  <span>{allocations[idx] ?? 0}</span>
                  <button
                    type="button"
                    aria-label="增加伤害指示物"
                    disabled={full(idx)}
                    onClick={() =>
                      onChangeAllocations((prev) =>
                        prev.map((v, i) => (i === idx ? v + increment : v)),
                      )
                    }
                  >
                    <UiIcon name="plus" size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
          <button
            type="button"
            disabled={!ready}
            onClick={() => onSubmitDecision({ kind: "allocate_counters", allocations })}
            className="prompt-primary-btn full"
          >
            {prompt.allowZero && !used ? "跳过" : "确认分配"}
          </button>
        </div>
      </div>
    );
  }

  const viewingCards = envelope.view.viewing ?? null;
  const provisionalCoins = envelope.view.provisionalCoins ?? null;
  const headsCount = provisionalCoins ? provisionalCoins.filter(Boolean).length : 0;
  const stadiumName = envelope.view.stadium
    ? catalog[envelope.view.stadium.print]?.name
    : undefined;
  const subtitle = prompt.reason
    ? prompt.reason === "optional_shuffle_source" && selfPlayer.bench.length === 0
      ? `${REASON_LABELS[prompt.reason] ?? prompt.reason}（注意：己方备战区为空，洗回后将立即判负）`
      : prompt.reason === "additional_discard_cost" &&
          prompt.options.length === 1 &&
          Number(prompt.options[0]) === 1
        ? "当前只能执行追加效果，需先支付额外弃牌费用"
        : (REASON_LABELS[prompt.reason] ?? prompt.reason)
    : null;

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
                  ? "调整结算顺序"
                  : "选择结算选项"}
          </h3>
          {peekButton}
        </div>
        {subtitle && <p className="prompt-subtitle">{subtitle}</p>}

        {viewingCards && viewingCards.length > 0 && (
          <div className="prompt-viewing-wrap">
            <div className="prompt-section-label blue">
              当前公开检视的手牌 ({viewingCards.length})
            </div>
            <div className="prompt-viewing-row">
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
          <div className="prompt-option-col">
            {orderedOptions.map((optNum, idx) => (
              <div key={optNum} className="prompt-order-row">
                <span>
                  第 {idx + 1} 位 · 效果分支 #{optNum + 1}
                </span>
                <div className="prompt-order-btns">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => onMoveOrderItem(idx, -1)}
                  >
                    上移
                  </button>
                  <button
                    type="button"
                    disabled={idx === orderedOptions.length - 1}
                    onClick={() => onMoveOrderItem(idx, 1)}
                  >
                    下移
                  </button>
                </div>
              </div>
            ))}
            <button
              type="button"
              onClick={() => onSubmitDecision({ kind: "choose_order", order: orderedOptions })}
              className="prompt-primary-btn full"
            >
              确认排列顺序
            </button>
          </div>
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
                {prompt.attackNames?.[idx] ??
                  (prompt.reason === "recover_hand_or_deck"
                    ? Number(opt) === 0
                      ? "将 1 张宝可梦加入手牌"
                      : "将 3 张宝可梦洗回牌库（不足时全部）"
                    : prompt.reason === "blind_hand"
                      ? "手牌 " + (Number(opt) + 1)
                      : prompt.reason === "additional_discard_cost"
                        ? Number(opt) === 1
                          ? "支付额外费用"
                          : "不支付额外费用"
                        : prompt.reason === "optional_named_ability" ||
                            prompt.reason === "optional_inspect_bench" ||
                            prompt.reason === "optional_energy" ||
                            prompt.reason === "optional_search"
                          ? idx
                            ? "发动特性"
                            : "不发动"
                          : prompt.reason === "optional_stadium_discard"
                            ? idx
                              ? stadiumName
                                ? `弃置「${stadiumName}」`
                                : "弃置竞技场"
                              : stadiumName
                                ? `保留「${stadiumName}」`
                                : "保留竞技场"
                            : prompt.reason === "optional_shuffle_source"
                              ? idx
                                ? "洗回牌库"
                                : "留在场上"
                              : prompt.reason === "counter_count"
                                ? `移动 ${opt} 个`
                                : String(opt) === "decline"
                                  ? "不发动 / 保持原状"
                                  : String(opt) === "reroll"
                                    ? "发动重掷"
                                    : `选项 ${idx + 1}（${String(opt)}）`)}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
