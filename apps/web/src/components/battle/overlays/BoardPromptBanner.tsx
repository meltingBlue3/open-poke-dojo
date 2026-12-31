import type { PlayerPrompt } from "@open-poke-dojo/engine";
import { describeBoardPromptTitle } from "../logic/promptText";
import type { BoardGuideBannerProps } from "./overlayTypes";
function renderAllocationBanner(
  {
    isTouchInput,
    allocations,
    onResetAllocations,
    onSubmitDecision,
  }: Pick<
    BoardGuideBannerProps,
    "isTouchInput" | "allocations" | "onResetAllocations" | "onSubmitDecision"
  >,
  activePrompt: PlayerPrompt,
  title: string,
) {
  const total = activePrompt.total ?? 1;
  const used = allocations.reduce((a, b) => a + b, 0);
  const ready =
    allocations.length === activePrompt.options.length &&
    (used === total || (Boolean(activePrompt.allowZero) && used < total));
  return (
    <div
      className="board-guide-banner"
      data-testid="board-prompt-banner"
      data-prompt-kind="allocate_counters"
    >
      <div className="board-guide-text">
        <strong>{title}</strong>
        <span>
          已分配 {used}/{total} 个（{used * 10} 伤害）
          {activePrompt.maxPerTarget
            ? ` · ${activePrompt.fixedPerTarget ? "每只选中目标固定" : "每只最多"} ${activePrompt.maxPerTarget} 个`
            : ""}
          {!isTouchInput
            ? ` · 左键 +${activePrompt.fixedPerTarget ?? 1} / 右键 -${activePrompt.fixedPerTarget ?? 1}`
            : ""}
        </span>
      </div>
      <div className="board-guide-actions">
        {used > 0 && (
          <button type="button" className="guide-btn ghost" onClick={onResetAllocations}>
            重置
          </button>
        )}
        <button
          type="button"
          className="guide-btn primary"
          data-testid="allocate-confirm-btn"
          disabled={!ready}
          onClick={() => onSubmitDecision({ kind: "allocate_counters", allocations })}
        >
          {activePrompt.allowZero && used === 0 ? "跳过" : "确认分配"}
        </button>
      </div>
    </div>
  );
}
function renderBenchSelectionBanner(
  {
    evolveBenchSelected,
    onSubmitDecision,
  }: Pick<BoardGuideBannerProps, "evolveBenchSelected" | "onSubmitDecision">,
  activePrompt: PlayerPrompt,
  title: string,
) {
  const minReq = activePrompt.exact ?? activePrompt.min ?? 1;
  const maxAllowed = activePrompt.exact ?? activePrompt.max;
  const valid = evolveBenchSelected.length >= minReq && evolveBenchSelected.length <= maxAllowed;
  return (
    <div
      className="board-guide-banner"
      data-testid="board-prompt-banner"
      data-prompt-kind={activePrompt.filterDesc ?? "select_bench"}
    >
      <div className="board-guide-text">
        <strong>{title}</strong>
        <span>
          已选 {evolveBenchSelected.length} / {maxAllowed} 只
        </span>
      </div>
      <div className="board-guide-actions">
        <button
          type="button"
          className="guide-btn primary"
          data-testid="evolve-bench-confirm-btn"
          disabled={!valid}
          onClick={() => onSubmitDecision({ kind: "select_cards", cards: evolveBenchSelected })}
        >
          确认目标
        </button>
      </div>
    </div>
  );
}
function renderOverflowBanner(
  {
    overflowBenchSelected,
    onResetOverflowBench,
    onSubmitDecision,
  }: Pick<
    BoardGuideBannerProps,
    "overflowBenchSelected" | "onResetOverflowBench" | "onSubmitDecision"
  >,
  activePrompt: PlayerPrompt,
  title: string,
) {
  const exact = activePrompt.exact ?? activePrompt.max ?? 1;
  const valid = overflowBenchSelected.length === exact;
  return (
    <div
      className="board-guide-banner"
      data-testid="board-prompt-banner"
      data-prompt-kind="overflow_bench"
    >
      <div className="board-guide-text">
        <strong>{title}</strong>
        <span>
          已选 {overflowBenchSelected.length}/{exact}
        </span>
      </div>
      <div className="board-guide-actions">
        {overflowBenchSelected.length > 0 && (
          <button type="button" className="guide-btn ghost" onClick={onResetOverflowBench}>
            重置
          </button>
        )}
        <button
          type="button"
          className="guide-btn primary"
          data-testid="overflow-bench-confirm-btn"
          disabled={!valid}
          onClick={() => onSubmitDecision({ kind: "overflow", indices: overflowBenchSelected })}
        >
          确认弃置
        </button>
      </div>
    </div>
  );
}

export function renderBoardPromptBanner(props: BoardGuideBannerProps, activePrompt: PlayerPrompt) {
  const { envelope, catalog } = props;
  const title = describeBoardPromptTitle(activePrompt, envelope, catalog);
  if (activePrompt.kind === "allocate_counters")
    return renderAllocationBanner(props, activePrompt, title);
  if (activePrompt.kind === "select_cards" && activePrompt.zone === "bench")
    return renderBenchSelectionBanner(props, activePrompt, title);
  if (activePrompt.kind === "overflow" && activePrompt.overflow?.kind === "bench")
    return renderOverflowBanner(props, activePrompt, title);
  return (
    <div
      className="board-guide-banner"
      data-testid="board-prompt-banner"
      data-prompt-kind={activePrompt.kind}
    >
      <div className="board-guide-text">
        <strong>{title}</strong>
      </div>
    </div>
  );
}
