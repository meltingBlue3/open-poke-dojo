import { Button, CardFace, DecisionActions, ModalDialog, UiIcon } from "@open-poke-dojo/ui";
import { buildHudFromProjectedEntity } from "../../../utils/battleHud";
import { presentationReason } from "../presentation";
import { REASON_LABELS, resolveTargetLabel } from "./promptShared";
import type { GenericPromptModalProps } from "./GenericPromptModal";
import styles from "./GenericPromptModal.module.css";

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
    <ModalDialog
      ariaLabel="选择备战宝可梦上场"
      title="选择 1 只备战宝可梦推上战斗场"
      size="md"
      dialogRef={dialogRef}
      testId="promote-modal"
      cardClassName={styles.promoteCard}
    >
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
    </ModalDialog>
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
    <ModalDialog
      ariaLabel={title}
      title={title}
      size="md"
      dialogRef={dialogRef}
      testId="select-target-modal"
    >
      <DecisionActions
        mode="symmetric"
        layout="column"
        options={prompt.options.map((opt) => {
          const target = String(opt);
          return {
            key: target,
            label: resolveTargetLabel(catalog, target, seat, envelope, false),
            onClick: () => onSubmitDecision({ kind: "select_target", target }),
          };
        })}
      />
    </ModalDialog>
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
  const subtitle = prompt.maxPerTarget
    ? `${prompt.fixedPerTarget ? "每只选中目标固定" : "每只最多"} ${prompt.maxPerTarget} 个${prompt.allowZero ? "，可跳过" : ""}`
    : undefined;

  return (
    <ModalDialog
      ariaLabel="分配伤害指示物"
      title={`分配伤害指示物（已分配 ${used} / ${total}）`}
      subtitle={subtitle}
      size="md"
      dialogRef={dialogRef}
      footer={
        <Button
          intent="primary"
          fullWidth
          disabled={!ready}
          onClick={() => onSubmitDecision({ kind: "allocate_counters", allocations })}
        >
          {prompt.allowZero && !used ? "跳过" : "确认分配"}
        </Button>
      }
    >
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
                  onChangeAllocations((prev) => prev.map((v, i) => (i === idx ? v + increment : v)))
                }
              >
                <UiIcon name="plus" size={14} />
              </button>
            </div>
          </div>
        ))}
      </div>
    </ModalDialog>
  );
}
