import type { ReactNode, RefObject } from "react";
import type { Decision, PlayerPrompt, SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import {
  Button,
  CardFace,
  DecisionActions,
  ModalDialog,
  UiIcon,
  type CardPresentation,
} from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../../utils/battleHud";
import { PromoteFallback, TargetFallback, AllocateFallback } from "./GenericPromptFallbacks";
import { OrderPrompt } from "./OrderPrompt";
import { PromptPreview } from "./PromptPreview";
import { presentationReason } from "../presentation";
import { promptSubtitle } from "./promptShared";
import {
  resolveDecisionPresentation,
  type DecisionActionModel,
  type SourceCardExcerpt,
} from "./decisionPresentation";
import styles from "./GenericPromptModal.module.css";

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

function SourceCardContext({
  card,
  excerpt,
  onZoomCard,
}: {
  card: CardPresentation;
  excerpt: SourceCardExcerpt | null;
  onZoomCard?: ((card: CardPresentation) => void) | undefined;
}) {
  return (
    <div className={styles.sourceStrip} data-testid="prompt-source-card">
      <div className={styles.sourceThumb}>
        <CardFace card={card} width={56} density="micro" onClick={() => onZoomCard?.(card)} />
      </div>
      <div className={styles.sourceInfo}>
        <div className={styles.sourceHeaderRow}>
          <span className={styles.sourceName}>{card.name}</span>
          {excerpt?.badge && <span className={styles.sourceBadge}>{excerpt.badge}</span>}
        </div>
        {excerpt?.text && <p className={styles.sourceExcerpt}>{excerpt.text}</p>}
      </div>
    </div>
  );
}

function DecisionActionsBlock({
  actions,
  onSubmitDecision,
}: {
  actions: DecisionActionModel;
  onSubmitDecision: (decision: Decision) => void;
}) {
  if (actions.mode === "single") {
    return (
      <Button
        intent="primary"
        fullWidth
        data-action-intent="primary"
        onClick={() => onSubmitDecision(actions.action.decision)}
      >
        {actions.action.label}
      </Button>
    );
  }
  if (actions.mode === "confirm") {
    return (
      <DecisionActions
        mode="confirm"
        tone={actions.tone}
        primary={{
          key: actions.primary.key,
          label: actions.primary.label,
          onClick: () => onSubmitDecision(actions.primary.decision),
        }}
        secondary={{
          key: actions.secondary.key,
          label: actions.secondary.label,
          onClick: () => onSubmitDecision(actions.secondary.decision),
        }}
      />
    );
  }
  return (
    <DecisionActions
      mode="symmetric"
      layout={actions.layout}
      options={actions.options.map((item) => ({
        key: item.key,
        label: item.label,
        onClick: () => onSubmitDecision(item.decision),
      }))}
    />
  );
}

function OverflowPromptModal(props: GenericPromptModalProps) {
  const {
    prompt,
    seat,
    envelope,
    catalog,
    dialogRef,
    selectedNumbers,
    peekButton,
    onChangeSelectedNumbers,
    onSubmitDecision,
  } = props;
  const selfPlayer = envelope.view.players[seat];
  const reason = presentationReason(prompt, envelope);
  const subtitle = promptSubtitle(prompt, reason, selfPlayer.bench.length);
  const required = prompt.exact ?? 1;
  const title = `场上超出上限，请选择 ${required} 项弃置`;

  return (
    <ModalDialog
      ariaLabel={title}
      title={title}
      subtitle={subtitle}
      headerActions={peekButton}
      size="md"
      dialogRef={dialogRef}
      testId="generic-prompt-modal"
      footer={
        <Button
          intent="primary"
          fullWidth
          disabled={selectedNumbers.length !== required}
          onClick={() => onSubmitDecision({ kind: "overflow", indices: selectedNumbers })}
        >
          确认弃置 ({selectedNumbers.length}/{required})
        </Button>
      }
    >
      <div className="prompt-overflow-wrap">
        {prompt.options.map((opt) => {
          const idx = Number(opt);
          const picked = selectedNumbers.includes(idx);
          const benchMon = prompt.overflow?.kind === "bench" ? selfPlayer.bench[idx] : undefined;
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
    </ModalDialog>
  );
}

function RpsPromptModal({
  dialogRef,
  peekButton,
  onSubmitDecision,
}: Pick<GenericPromptModalProps, "dialogRef" | "peekButton" | "onSubmitDecision">) {
  return (
    <ModalDialog
      ariaLabel="猜拳裁定"
      title="猜拳裁定"
      subtitle="请选择出拳手势以决定先手选择权"
      headerActions={peekButton}
      size="sm"
      dialogRef={dialogRef}
      testId="generic-prompt-modal"
      footer={
        <DecisionActions
          mode="symmetric"
          layout="grid"
          options={(
            [
              { sign: "rock", label: "石头" },
              { sign: "paper", label: "布" },
              { sign: "scissors", label: "剪刀" },
            ] as const
          ).map((item) => ({
            key: item.sign,
            label: item.label,
            onClick: () => onSubmitDecision({ kind: "rps", sign: item.sign }),
          }))}
        />
      }
    >
      {null}
    </ModalDialog>
  );
}

function OrderPromptModal({
  prompt,
  seat,
  envelope,
  catalog,
  dialogRef,
  orderedOptions,
  peekButton,
  onMoveOrderItem,
  onZoomCard,
  onSubmitDecision,
}: GenericPromptModalProps) {
  const reason = presentationReason(prompt, envelope);
  const title = prompt.candidates ? "重排牌库顶" : "调整结算顺序";
  const subtitle = promptSubtitle(prompt, reason, envelope.view.players[seat].bench.length);
  return (
    <ModalDialog
      ariaLabel={title}
      title={title}
      subtitle={subtitle}
      headerActions={peekButton}
      size="md"
      dialogRef={dialogRef}
      testId="generic-prompt-modal"
    >
      <OrderPrompt
        prompt={prompt}
        sources={envelope.view.promptMeta?.orderSources}
        options={orderedOptions}
        catalog={catalog}
        onMove={onMoveOrderItem}
        onZoom={onZoomCard}
        onSubmit={onSubmitDecision}
      />
    </ModalDialog>
  );
}

export function GenericPromptModal(props: GenericPromptModalProps) {
  const { prompt, seat, envelope, catalog, dialogRef, peekButton, onZoomCard, onSubmitDecision } =
    props;

  if (prompt.kind === "promote") return <PromoteFallback {...props} />;
  if (prompt.kind === "select_target") return <TargetFallback {...props} />;
  if (prompt.kind === "allocate_counters") return <AllocateFallback {...props} />;
  if (prompt.kind === "rps") return <RpsPromptModal {...props} />;
  if (prompt.kind === "overflow") return <OverflowPromptModal {...props} />;
  if (prompt.kind === "choose_order") return <OrderPromptModal {...props} />;

  const presentation = resolveDecisionPresentation(prompt, seat, envelope, catalog);
  const compactActions =
    presentation.actions.mode !== "symmetric" || presentation.actions.options.length <= 4;
  const actionsNode = (
    <DecisionActionsBlock actions={presentation.actions} onSubmitDecision={onSubmitDecision} />
  );
  const hasPreview = Boolean(
    envelope.view.viewing?.length || envelope.view.provisionalCoins?.length,
  );
  const hasBody = Boolean(
    presentation.sourceCard || presentation.dangerNotice || hasPreview || !compactActions,
  );

  return (
    <ModalDialog
      ariaLabel={presentation.title}
      title={presentation.title}
      subtitle={presentation.subtitle}
      headerActions={peekButton}
      size="md"
      dialogRef={dialogRef}
      testId="generic-prompt-modal"
      footer={compactActions ? actionsNode : undefined}
    >
      {hasBody ? (
        <div className={styles.bodyStack}>
          {presentation.sourceCard && (
            <SourceCardContext
              card={presentation.sourceCard}
              excerpt={presentation.sourceExcerpt}
              onZoomCard={onZoomCard}
            />
          )}
          {presentation.dangerNotice && (
            <div className={styles.dangerBanner} role="alert">
              <span className={styles.dangerBannerIcon} aria-hidden="true">
                <UiIcon name="alert-circle" size={15} />
              </span>
              <span>{presentation.dangerNotice}</span>
            </div>
          )}
          <PromptPreview envelope={envelope} catalog={catalog} onZoomCard={onZoomCard} />
          {!compactActions && actionsNode}
        </div>
      ) : null}
    </ModalDialog>
  );
}
