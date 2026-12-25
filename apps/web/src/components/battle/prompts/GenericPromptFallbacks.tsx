import { CardFace, UiIcon } from "@open-poke-dojo/ui";
import { buildHudFromProjectedEntity } from "../../../utils/battleHud";
import { presentationReason } from "../presentation";
import { REASON_LABELS, resolveTargetLabel } from "./promptShared";
import type { GenericPromptModalProps } from "./GenericPromptModal";

export function PromoteFallback({
  prompt,
  seat,
  envelope,
  catalog,
  isMobile,
  dialogRef,
  onSubmitDecision,
}: GenericPromptModalProps) {
  const selfPlayer = envelope.view.players[seat];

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
export function TargetFallback({
  prompt,
  seat,
  envelope,
  catalog,
  dialogRef,
  onSubmitDecision,
}: GenericPromptModalProps) {
  const reason = presentationReason(prompt, envelope);

  const title = (reason && REASON_LABELS[reason]) || "选择效果目标";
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
export function AllocateFallback({
  prompt,
  seat,
  envelope,
  catalog,
  dialogRef,
  allocations,
  onChangeAllocations,
  onSubmitDecision,
}: GenericPromptModalProps) {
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
