import { useLayoutEffect, useState, type ReactElement, type RefObject } from "react";
import type { Action, Decision, PlayerPrompt, SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import { CardFace, EnergyIcon, UiIcon, type CardPresentation } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../utils/battleHud";
import type { OpponentSpotlightState } from "../../hooks/useBattleEventFx";
import {
  describeActionKind,
  describeBoardPromptTitle,
  getAttackDisabledReason,
  getEntityAtSlot,
  isEmbraceCard,
  type BattlePlayerView,
  type BoardInteractionMode,
  type RetreatAnalysis,
  type SelectedSubject,
} from "./battleTypes";

interface AnchorCoords {
  cx: number;
  cy: number;
  left: number;
  right: number;
  top: number;
  bottom: number;
  matW: number;
  matH: number;
}

function measureSlotInMat(
  mat: HTMLElement | null,
  owner: "self" | "opp",
  slot: number,
): AnchorCoords | null {
  if (!mat) return null;
  const el = mat.querySelector<HTMLElement>(
    `[data-board-owner="${owner}"][data-board-slot="${slot}"]`,
  );
  if (!el) return null;
  const matRect = mat.getBoundingClientRect();
  const elRect = el.getBoundingClientRect();
  const effScale = mat.offsetWidth > 0 ? matRect.width / mat.offsetWidth : 1;
  const inv = effScale > 0 ? 1 / effScale : 1;
  const left = (elRect.left - matRect.left) * inv;
  const top = (elRect.top - matRect.top) * inv;
  const width = elRect.width * inv;
  const height = elRect.height * inv;
  return {
    cx: left + width / 2,
    cy: top + height / 2,
    left,
    right: left + width,
    top,
    bottom: top + height,
    matW: mat.offsetWidth || matRect.width,
    matH: mat.offsetHeight || matRect.height,
  };
}

export interface BoardGuideBannerProps {
  isMobile: boolean;
  isTouchInput?: boolean;
  useSheetInspector?: boolean;
  isSpectator: boolean;
  oppSeat: SeatId;
  oppName: string;
  envelope: BattleViewEnvelope;
  catalog: BattleCatalog;
  selfPlayer: BattlePlayerView;
  mode: BoardInteractionMode;
  selected: SelectedSubject;
  activePrompt: PlayerPrompt | null;
  retreatAnalysis: RetreatAnalysis;
  discardPsychicCount: number;
  validHandTargetCount: number;
  allocations: number[];
  evolveBenchSelected: string[];
  overflowBenchSelected: number[];
  otherSeatPending: boolean;
  commandPending: boolean;
  onSetMode: (mode: BoardInteractionMode) => void;
  onCancelMode: () => void;
  onSubmitDecision: (decision: Decision) => void;
  onResetAllocations: () => void;
  onResetOverflowBench: () => void;
  onOpenMobileInspector: () => void;
  onSwitchSeat: (seat: SeatId) => void;
}

export function renderBoardGuideBanner({
  isMobile,
  isTouchInput = isMobile,
  useSheetInspector = isMobile,
  isSpectator,
  oppSeat,
  oppName,
  envelope,
  catalog,
  selfPlayer,
  mode,
  selected,
  activePrompt,
  retreatAnalysis,
  discardPsychicCount,
  validHandTargetCount,
  allocations,
  evolveBenchSelected,
  overflowBenchSelected,
  otherSeatPending,
  commandPending,
  onSetMode,
  onCancelMode,
  onSubmitDecision,
  onResetAllocations,
  onResetOverflowBench,
  onOpenMobileInspector,
  onSwitchSeat,
}: BoardGuideBannerProps): ReactElement | null {
  // A. Mandatory board-direct engine prompts
  if (activePrompt) {
    const title = describeBoardPromptTitle(activePrompt, envelope, catalog);

    if (activePrompt.kind === "allocate_counters") {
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
              已分配 {used}/{total}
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

    if (activePrompt.kind === "select_cards" && activePrompt.zone === "bench") {
      const minReq = activePrompt.exact ?? activePrompt.min ?? 1;
      const maxAllowed = activePrompt.exact ?? activePrompt.max;
      const valid =
        evolveBenchSelected.length >= minReq && evolveBenchSelected.length <= maxAllowed;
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

    if (activePrompt.kind === "overflow" && activePrompt.overflow?.kind === "bench") {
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

  // B. Player-initiated interactive modes
  if (mode.kind === "retreat") {
    const ready = retreatAnalysis.matchedDiscard !== null;
    return (
      <div className="board-guide-banner" data-testid="board-mode-banner" data-mode="retreat">
        <div className="board-guide-text">
          <strong>
            {retreatAnalysis.isFree
              ? "免费撤退：点击己方高亮备战宝可梦换上场"
              : ready
                ? `撤退费用已满足（${retreatAnalysis.selectedUnits}/${retreatAnalysis.requiredCost}）：点击己方高亮备战宝可梦`
                : `撤退步骤 1/2：勾选要弃置的能量（已选 ${retreatAnalysis.selectedUnits}/${retreatAnalysis.requiredCost} 单位）`}
          </strong>
        </div>
        <div className="board-guide-actions">
          <button type="button" className="guide-btn ghost" onClick={onCancelMode}>
            取消
          </button>
        </div>
      </div>
    );
  }

  if (mode.kind === "embrace") {
    return (
      <div className="board-guide-banner" data-testid="board-mode-banner" data-mode="embrace">
        <div className="board-guide-text">
          <strong>精神拥抱：点击己方高亮超属性宝可梦附着 1 张基本超能量（+20 伤害）</strong>
          <span data-testid="embrace-remaining-count">
            弃牌区剩余基本超能量：{discardPsychicCount} 张 · 可连续点击充能
          </span>
        </div>
        <div className="board-guide-actions">
          <button
            type="button"
            className="guide-btn primary"
            data-testid="embrace-done-btn"
            onClick={onCancelMode}
          >
            完成
          </button>
        </div>
      </div>
    );
  }

  if (mode.kind === "candy") {
    const basicMon = mode.targetSlot !== null ? getEntityAtSlot(selfPlayer, mode.targetSlot) : null;
    const basicName = basicMon ? (catalog[basicMon.print]?.name ?? "基础宝可梦") : "";
    const stage2Item = mode.stage2Ref
      ? (selfPlayer.hand ?? []).find((h) => h.ref === mode.stage2Ref)
      : null;
    const stage2Name = stage2Item ? (catalog[stage2Item.print]?.name ?? "2 阶宝可梦") : "";
    return (
      <div className="board-guide-banner" data-testid="board-mode-banner" data-mode="candy">
        <div className="board-guide-text">
          <strong>
            {mode.targetSlot !== null
              ? `神奇糖果 → ${basicName}：点击手牌中高亮的 2 阶进化卡完成跳级进化`
              : stage2Name
                ? `神奇糖果 + ${stage2Name}：点击场上高亮的基础宝可梦`
                : "神奇糖果：点击场上可跳级进化高亮的基础宝可梦（或先点手牌 2 阶卡）"}
          </strong>
        </div>
        <div className="board-guide-actions">
          {mode.targetSlot !== null && (
            <button
              type="button"
              className="guide-btn ghost"
              onClick={() =>
                onSetMode({
                  kind: "candy",
                  candyRef: mode.candyRef,
                  targetSlot: null,
                  stage2Ref: null,
                })
              }
            >
              重选基础
            </button>
          )}
          <button type="button" className="guide-btn ghost" onClick={onCancelMode}>
            取消
          </button>
        </div>
      </div>
    );
  }

  if (selected?.kind === "hand" && validHandTargetCount > 0) {
    const card = catalog[selected.printId];
    return (
      <div className="board-guide-banner" data-testid="board-mode-banner" data-mode="hand-target">
        <div className="board-guide-text">
          <strong>{card?.name ?? "手牌"}：点击或拖向场上高亮宝可梦即可生效</strong>
        </div>
        <div className="board-guide-actions">
          {useSheetInspector && (
            <button type="button" className="guide-btn ghost" onClick={onOpenMobileInspector}>
              卡面详情
            </button>
          )}
          <button type="button" className="guide-btn ghost" onClick={onCancelMode}>
            取消
          </button>
        </div>
      </div>
    );
  }

  // C. Solo Mirror turn handoff banner when viewing waiting seat
  if (!isSpectator && envelope.mode === "solo_mirror" && otherSeatPending) {
    return (
      <div className="board-guide-banner mirror-handoff" data-testid="mirror-handoff-banner">
        <div className="board-guide-text">
          <strong>
            当前轮到 席位 {oppSeat}（{oppName}）操作
          </strong>
        </div>
        <div className="board-guide-actions">
          <button
            type="button"
            className="guide-btn primary"
            data-testid="mirror-quick-switch-btn"
            disabled={commandPending}
            onClick={() => onSwitchSeat(oppSeat)}
          >
            切至席位 {oppSeat}
          </button>
        </div>
      </div>
    );
  }

  return null;
}

export interface BattleBoardOverlaysProps extends BoardGuideBannerProps {
  boardRef: RefObject<HTMLDivElement | null>;
  seat: SeatId;
  oppPlayer: BattlePlayerView;
  legalActions: readonly Action[];
  isMyTurn: boolean;
  retreatActions: readonly Extract<Action, { kind: "retreat" }>[];
  embraceActions: readonly Extract<Action, { kind: "embrace" }>[];
  transferSourceSlot: number | null;
  transferTargetSlot: number | null;
  transferHoverSlot: number | null;
  askAttack: boolean;
  scale?: number;
  spotlight?: OpponentSpotlightState | null;
  onFireAction: (action: Action) => void;
  onRequestConfirmAttack: (action: Action) => void;
  onToggleRetreatDiscard: (attIdx: number) => void;
  onStartRetreat: () => void;
  onZoomCard: (card: CardPresentation) => void;
  onInspectFieldEntity?:
    | ((owner: "self" | "opp", slot: number, focusPrintId?: number, isToolPeek?: boolean) => void)
    | undefined;
}

export function BattleBoardOverlays({
  boardRef,
  isMobile,
  isTouchInput = isMobile,
  useSheetInspector = isMobile,
  isSpectator,
  seat,
  oppSeat,
  oppName,
  envelope,
  catalog,
  selfPlayer,
  oppPlayer,
  legalActions,
  isMyTurn,
  mode,
  selected,
  activePrompt,
  retreatAnalysis,
  retreatActions,
  embraceActions,
  discardPsychicCount,
  validHandTargetCount,
  allocations,
  evolveBenchSelected,
  overflowBenchSelected,
  transferSourceSlot,
  transferTargetSlot,
  transferHoverSlot,
  otherSeatPending,
  commandPending,
  askAttack,
  scale = 1,
  spotlight = null,
  onSetMode,
  onCancelMode,
  onFireAction,
  onRequestConfirmAttack,
  onSubmitDecision,
  onResetAllocations,
  onResetOverflowBench,
  onToggleRetreatDiscard,
  onStartRetreat,
  onOpenMobileInspector,
  onZoomCard,
  onInspectFieldEntity,
  onSwitchSeat,
}: BattleBoardOverlaysProps) {
  const view = envelope.view;

  // Measure card anchors inside .mat for Munkidori connector line & anchored popovers
  const [coords, setCoords] = useState<{
    context: AnchorCoords | null;
    multi: AnchorCoords | null;
    from: AnchorCoords | null;
    to: AnchorCoords | null;
  }>({ context: null, multi: null, from: null, to: null });

  const promptMeta = view.promptMeta;
  const resolvedFromSlot = promptMeta?.transferFrom ?? transferSourceSlot;
  const resolvedToSlot =
    promptMeta?.transferTo ??
    (activePrompt?.reason === "counter_target" ? transferHoverSlot : transferTargetSlot);

  useLayoutEffect(() => {
    const mat = boardRef.current;
    if (!mat) return;
    const recompute = () => {
      const context = mode.kind === "context" ? measureSlotInMat(mat, "self", mode.slot) : null;
      const multi =
        mode.kind === "hand_multi_action" ? measureSlotInMat(mat, "self", mode.targetSlot) : null;
      const from =
        activePrompt &&
        (activePrompt.reason === "counter_target" || activePrompt.reason === "counter_count") &&
        resolvedFromSlot !== null
          ? measureSlotInMat(mat, "self", resolvedFromSlot)
          : null;
      const to =
        activePrompt &&
        (activePrompt.reason === "counter_target" || activePrompt.reason === "counter_count") &&
        resolvedToSlot !== null
          ? measureSlotInMat(mat, "opp", resolvedToSlot)
          : null;
      setCoords({ context, multi, from, to });
    };
    recompute();
    const ro = typeof ResizeObserver !== "undefined" ? new ResizeObserver(recompute) : null;
    ro?.observe(mat);
    window.addEventListener("resize", recompute);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", recompute);
    };
  }, [
    boardRef,
    scale,
    mode,
    activePrompt,
    resolvedFromSlot,
    resolvedToSlot,
    selfPlayer.bench.length,
    oppPlayer.bench.length,
    isMobile,
  ]);

  // Desktop renders top-center floating guide banner; Mobile embeds it inline inside .table-mid
  const desktopGuideBanner = isMobile
    ? null
    : renderBoardGuideBanner({
        isMobile,
        isTouchInput,
        useSheetInspector,
        isSpectator,
        oppSeat,
        oppName,
        envelope,
        catalog,
        selfPlayer,
        mode,
        selected,
        activePrompt,
        retreatAnalysis,
        discardPsychicCount,
        validHandTargetCount,
        allocations,
        evolveBenchSelected,
        overflowBenchSelected,
        otherSeatPending,
        commandPending,
        onSetMode,
        onCancelMode,
        onSubmitDecision,
        onResetAllocations,
        onResetOverflowBench,
        onOpenMobileInspector,
        onSwitchSeat,
      });

  // --- 2. Retreat Step 1: Attached Energy Entity Strip ---
  const renderRetreatEnergyStrip = () => {
    if (mode.kind !== "retreat" || retreatAnalysis.isFree) return null;
    const ready = retreatAnalysis.matchedDiscard !== null;
    return (
      <div
        className="retreat-energy-strip"
        data-testid="retreat-energy-strip"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="retreat-energy-hd">
          <span>
            撤退弃能：
            <strong className={ready ? "ready" : ""}>
              {retreatAnalysis.selectedUnits} / {retreatAnalysis.requiredCost}
            </strong>{" "}
            单位
          </span>
          {ready && <span className="retreat-step2-hint">点击高亮备战卡换位</span>}
        </div>
        <div className="retreat-energy-cards">
          {retreatAnalysis.energyOptions.map((opt) => {
            const card = catalog[opt.printId];
            if (!card) return null;
            return (
              <button
                key={`retreat-att-${opt.attIdx}`}
                type="button"
                className={`retreat-energy-item ${opt.selected ? "selected" : ""}`}
                data-testid={`retreat-energy-opt-${opt.attIdx}`}
                disabled={!opt.canToggle}
                onClick={() => onToggleRetreatDiscard(opt.attIdx)}
              >
                <div className="retreat-energy-thumb">
                  <CardFace
                    card={card}
                    width={isMobile ? 48 : 58}
                    density="micro"
                    selected={opt.selected}
                    dimmed={!opt.canToggle}
                  />
                  <span
                    className="retreat-unit-badge"
                    title={`${card.name}（1 张 · 可抵 ${opt.units} 撤退费用）`}
                  >
                    {opt.units}能
                  </span>
                  {opt.selected && <span className="retreat-pick-badge">弃置</span>}
                </div>
                <span className="retreat-energy-name">{card.name}</span>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  // --- 3. Munkidori Dashed Connector Line & Counter Count Popover ---
  const renderTransferOverlay = () => {
    if (
      !activePrompt ||
      (activePrompt.reason !== "counter_target" && activePrompt.reason !== "counter_count")
    ) {
      return null;
    }

    const from = coords.from;
    const to = coords.to;
    const targetMon = resolvedToSlot !== null ? getEntityAtSlot(oppPlayer, resolvedToSlot) : null;
    const targetName = targetMon ? (catalog[targetMon.print]?.name ?? "对手宝可梦") : "对手宝可梦";

    const popW = isMobile ? 210 : 232;
    const popLeft = to
      ? Math.max(10, Math.min(to.matW - popW - 10, to.cx - popW / 2))
      : isMobile
        ? 90
        : 364;
    const popTop = to ? Math.max(54, Math.min(to.matH - 120, to.bottom + 8)) : isMobile ? 230 : 220;

    return (
      <>
        {from && to && (
          <svg
            className="transfer-connector-svg"
            viewBox={`0 0 ${from.matW} ${from.matH}`}
            preserveAspectRatio="none"
            data-testid="transfer-connector-line"
          >
            <defs>
              <marker
                id="opd-transfer-arrow"
                viewBox="0 0 10 10"
                refX="7"
                refY="5"
                markerWidth="6"
                markerHeight="6"
                orient="auto-start-reverse"
              >
                <path d="M 0 1 L 10 5 L 0 9 z" fill="#9456b8" />
              </marker>
            </defs>
            <path
              d={`M ${from.cx} ${from.cy} Q ${(from.cx + to.cx) / 2 + 26} ${(from.cy + to.cy) / 2} ${to.cx} ${to.cy}`}
              stroke="#9456b8"
              strokeWidth="3.5"
              strokeDasharray="8 6"
              fill="none"
              markerEnd="url(#opd-transfer-arrow)"
            />
            <circle
              cx={from.cx}
              cy={from.cy}
              r="6"
              fill="#2f80ed"
              stroke="#ffffff"
              strokeWidth="2"
            />
            <circle cx={to.cx} cy={to.cy} r="6" fill="#ff5a5f" stroke="#ffffff" strokeWidth="2" />
          </svg>
        )}

        {activePrompt.kind === "choose_option" && activePrompt.reason === "counter_count" && (
          <div
            className="counter-count-popover"
            data-testid="counter-count-popover"
            style={{ left: popLeft, top: popTop, width: popW }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="counter-count-hd">
              <span>移至 {targetName}</span>
              {targetMon && <small>当前 HP {targetMon.hp}</small>}
            </div>
            <div className="counter-count-btns">
              {activePrompt.options.map((opt) => {
                const count = Number(opt);
                const dmg = count * 10;
                const ko = Boolean(targetMon && dmg >= targetMon.hp);
                return (
                  <button
                    key={count}
                    type="button"
                    className={ko ? "counter-opt-btn ko" : "counter-opt-btn"}
                    data-testid={`counter-count-btn-${count}`}
                    onClick={() => onSubmitDecision({ kind: "choose_option", option: count })}
                  >
                    <strong>{count}</strong>
                    <span>{ko ? "昏厥" : `-${dmg}`}</span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </>
    );
  };

  // --- 4. In-Board Context Action Popover for Own Field Pokémon ---
  const renderFieldContextPopover = () => {
    if (mode.kind !== "context" || activePrompt) return null;
    const slot = mode.slot;
    const entity = getEntityAtSlot(selfPlayer, slot);
    if (!entity) return null;
    const card = catalog[entity.print];
    if (!card) return null;

    const isSelfActive = slot === 0;
    const slotAttacks = isSelfActive
      ? legalActions.filter((a): a is Extract<Action, { kind: "attack" }> => a.kind === "attack")
      : [];
    const toolAttacks = view.stadium?.toolsSuppressed
      ? []
      : entity.attachments.flatMap((print, i) =>
          entity.roles[i] === "pokemon_tool" ? (catalog[print]?.attacksSummary ?? []) : [],
        );
    const attackSlots = [...card.attacksSummary, ...toolAttacks];
    const knownAttackIds = new Set(attackSlots.map((a) => a.id));
    const fallbackAttacks = slotAttacks
      .filter((a) => !knownAttackIds.has(a.attack))
      .map((a) => {
        const borrowed = /^perfection:(\d+):(.+)$/.exec(a.attack);
        if (borrowed) {
          const print = Number(borrowed[1]);
          const found = catalog[print]?.attacksSummary.find((s) => s.id === borrowed[2]);
          if (found)
            return { ...found, id: a.attack, name: catalog[print]!.name + " · " + found.name };
        }
        const lookupPrints = [
          ...entity.forms.flat(),
          ...entity.attachments,
          ...(view.stadium ? [view.stadium.print] : []),
        ];
        for (const pid of lookupPrints) {
          const found = catalog[pid]?.attacksSummary.find((s) => s.id === a.attack);
          if (found) return found;
        }
        return { id: a.attack, name: a.attack, cost: [] as number[], damage: 0, text: "" };
      });
    const allAttackSlots = [...attackSlots, ...fallbackAttacks];
    const slotAbilities = legalActions.filter(
      (a): a is Extract<Action, { kind: "ability" }> => a.kind === "ability" && a.target === slot,
    );
    const showEmbrace = isEmbraceCard(catalog, entity.print) && embraceActions.length > 0;
    const slotDiscardSelf = legalActions.find(
      (a) => a.kind === "discard_self" && a.target === slot,
    );
    const assembleActions = isSelfActive
      ? legalActions.filter(
          (a): a is Extract<Action, { kind: "assemble" }> => a.kind === "assemble",
        )
      : [];

    const abilityName = (action: Extract<Action, { kind: "ability" }>) => {
      const print =
        action.attachment === undefined ? card.printId : entity.attachments[action.attachment];
      const face = print === undefined ? undefined : catalog[print];
      return face?.abilitiesSummary.find((a) => a.id === action.slot)?.name ?? action.slot;
    };

    const isAsleepOrParalyzed = Boolean(
      entity.statuses.includes("sleep") || entity.statuses.includes("paralysis"),
    );

    const retreatDisabledReason = !isMyTurn
      ? "非己方回合"
      : selfPlayer.bench.length === 0
        ? "备战区为空"
        : selfPlayer.retreated
          ? "本回合已撤退"
          : entity.cannotRetreat
            ? "受效果限制无法撤退"
            : isAsleepOrParalyzed
              ? "睡眠/麻痹中"
              : "能量不足以撤退";

    const anchor = coords.context;
    const popW = isMobile ? 250 : 262;
    let popLeft = isMobile ? 70 : 520;
    let popTop = isMobile ? 430 : 390;

    if (anchor) {
      if (isMobile) {
        popLeft = Math.max(8, Math.min(anchor.matW - popW - 8, anchor.cx - popW / 2));
        popTop = slot === 0 ? Math.max(56, anchor.top - 10) : Math.max(56, anchor.top - 180);
        if (slot === 0) {
          // Place above Active card on mobile so Active & Bench remain clear
          popTop = Math.max(56, Math.min(anchor.matH - 280, anchor.top - 170));
        }
      } else {
        // Place neatly to the right of the clicked Pokémon (or left if near right edge)
        const rightCandidate = anchor.right + 12;
        const leftCandidate = anchor.left - popW - 12;
        popLeft =
          rightCandidate + popW <= anchor.matW - 12 ? rightCandidate : Math.max(12, leftCandidate);
        popTop =
          slot === 0
            ? Math.max(anchor.top + 22, Math.min(anchor.matH - 270, anchor.top + 22))
            : Math.max(16, Math.min(anchor.matH - 270, anchor.top - 8));
      }
    }

    const hasInteractiveActions =
      (!isSpectator && isSelfActive) ||
      slotAbilities.length > 0 ||
      showEmbrace ||
      Boolean(slotDiscardSelf) ||
      assembleActions.length > 0;
    if (!hasInteractiveActions) return null;

    return (
      <div
        className="field-action-popover"
        data-testid="field-action-popover"
        style={isMobile ? undefined : { left: popLeft, top: popTop, width: popW }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="field-popover-hd">
          <div>
            <strong>{card.name}</strong>
            <small>
              HP {entity.hp}/{entity.maxHp ?? card.hp ?? entity.hp}
            </small>
          </div>
          <button
            type="button"
            className="field-popover-close"
            aria-label="关闭操作浮层"
            onClick={onCancelMode}
          >
            <UiIcon name="close" size={14} />
          </button>
        </div>

        <div className="field-popover-body">
          {/* Attacks on Active Pokémon */}
          {isSelfActive && !isSpectator && allAttackSlots.length > 0 && (
            <div className="field-popover-group">
              {allAttackSlots.map((atk) => {
                const legal = slotAttacks.find((a) => a.attack === atk.id);
                return (
                  <button
                    key={atk.id}
                    type="button"
                    className={`popover-act-btn attack ${legal ? "" : "disabled"}`}
                    data-testid={`attack-btn-${atk.id}`}
                    disabled={!legal}
                    onClick={() =>
                      legal && (askAttack ? onRequestConfirmAttack(legal) : onFireAction(legal))
                    }
                  >
                    <div className="popover-act-row">
                      <span className="popover-cost-pips">
                        {atk.cost.length === 0 ? (
                          <span className="zero-cost-chip">0</span>
                        ) : (
                          atk.cost.map((c, idx) => (
                            <EnergyIcon key={`${atk.id}-c-${idx}`} code={c} size={13} />
                          ))
                        )}
                      </span>
                      <span className="popover-act-name">{atk.name}</span>
                      {atk.damage > 0 && <strong className="popover-dmg">{atk.damage}</strong>}
                    </div>
                    {!legal && (
                      <span className="popover-disabled-hint">
                        {getAttackDisabledReason({
                          isMyTurn,
                          turn: view.turn,
                          firstPlayer: view.firstPlayer,
                          seat,
                          entity,
                          attackCost: atk.cost,
                        })}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}

          {/* Legal Manual Abilities */}
          {!isSpectator && (slotAbilities.length > 0 || showEmbrace) && (
            <div className="field-popover-group">
              {showEmbrace && (
                <button
                  type="button"
                  className="popover-act-btn ability"
                  data-testid="ability-btn-embrace"
                  onClick={() => onSetMode({ kind: "embrace", sourceSlot: slot })}
                >
                  <div className="popover-act-row">
                    <UiIcon name="sparkles" size={13} />
                    <span className="popover-act-name">特性 · 精神拥抱</span>
                    <span className="popover-pill-count">弃牌超×{discardPsychicCount}</span>
                  </div>
                </button>
              )}
              {slotAbilities.map((ab, idx) => (
                <button
                  key={`ab-${ab.slot}-${idx}`}
                  type="button"
                  className="popover-act-btn ability"
                  data-testid={`ability-btn-${ab.slot}`}
                  onClick={() => onFireAction(ab)}
                >
                  <div className="popover-act-row">
                    <UiIcon name="sparkles" size={13} />
                    <span className="popover-act-name">特性 · {abilityName(ab)}</span>
                  </div>
                </button>
              ))}
            </div>
          )}

          {/* Retreat on Active Pokémon */}
          {isSelfActive && !isSpectator && (
            <button
              type="button"
              className={`popover-act-btn retreat ${retreatActions.length > 0 ? "" : "disabled"}`}
              data-testid="retreat-btn"
              disabled={retreatActions.length === 0}
              onClick={onStartRetreat}
            >
              <div className="popover-act-row">
                <UiIcon name="swap" size={13} />
                <span className="popover-act-name">
                  {describeActionKind("retreat")}
                  {retreatActions.length > 0
                    ? retreatAnalysis.isFree
                      ? "（免费）"
                      : `（费用 ${retreatAnalysis.requiredCost}）`
                    : ""}
                </span>
              </div>
              {retreatActions.length === 0 && (
                <span className="popover-disabled-hint">{retreatDisabledReason}</span>
              )}
            </button>
          )}

          {/* Discard self (Fossil/Doll) */}
          {slotDiscardSelf && !isSpectator && (
            <button
              type="button"
              className="popover-act-btn danger"
              data-testid="action-discard-self-btn"
              onClick={() => onFireAction(slotDiscardSelf)}
            >
              {describeActionKind("discard_self")}
            </button>
          )}

          {/* V-UNION Assemble */}
          {assembleActions.map((act, idx) => (
            <button
              key={`asm-${act.group}-${idx}`}
              type="button"
              className="popover-act-btn special"
              data-testid={`action-assemble-${act.group}`}
              onClick={() => onFireAction(act)}
            >
              {describeActionKind("assemble")} · {act.group}
            </button>
          ))}
        </div>

        <div className="field-popover-ft">
          <button
            type="button"
            className="popover-link-btn"
            onClick={() => {
              if (useSheetInspector) {
                onCancelMode();
                onOpenMobileInspector();
              } else if (onInspectFieldEntity) {
                onInspectFieldEntity("self", slot, card.printId, false);
              } else {
                onZoomCard(card);
              }
            }}
          >
            <UiIcon name="eye" size={13} />
            {useSheetInspector ? "查看详情与附着" : "放大卡面"}
          </button>
        </div>
      </div>
    );
  };

  // --- 5. Multi-action bubble when 1 hand card has 2+ distinct actions on same board target ---
  const renderMultiActionBubble = () => {
    if (mode.kind !== "hand_multi_action") return null;
    const anchor = coords.multi;
    const popW = 196;
    const popLeft = anchor
      ? Math.max(10, Math.min(anchor.matW - popW - 10, anchor.cx - popW / 2))
      : 380;
    const popTop = anchor ? Math.max(54, anchor.top - 96) : 340;
    return (
      <div
        className="field-action-popover compact"
        data-testid="multi-action-popover"
        style={isMobile ? undefined : { left: popLeft, top: popTop, width: popW }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="field-popover-hd">
          <strong>选择动作</strong>
          <button
            type="button"
            className="field-popover-close"
            aria-label="取消"
            onClick={onCancelMode}
          >
            <UiIcon name="close" size={13} />
          </button>
        </div>
        <div className="field-popover-body">
          {mode.actions.map((act, idx) => (
            <button
              key={`${act.kind}-${idx}`}
              type="button"
              className="popover-act-btn ability"
              onClick={() => onFireAction(act)}
            >
              {describeActionKind(act.kind)}
            </button>
          ))}
        </div>
      </div>
    );
  };

  const renderOpponentSpotlight = () => {
    if (!spotlight) return null;
    return (
      <button
        key={spotlight.key}
        type="button"
        className="spot"
        data-testid="opponent-spotlight"
        onClick={() => onZoomCard(spotlight.card)}
      >
        <div className="spot-thumb">
          <CardFace card={spotlight.card} width={isMobile ? 34 : 58} density="micro" />
        </div>
        <div className="spot-meta">
          <div className="spot-tag">{spotlight.tag}</div>
          <div className="spot-name">{spotlight.title}</div>
          {spotlight.sub && <div className="spot-sub">{spotlight.sub}</div>}
        </div>
      </button>
    );
  };

  return (
    <>
      {desktopGuideBanner}
      {renderOpponentSpotlight()}
      {renderRetreatEnergyStrip()}
      {renderTransferOverlay()}
      {renderFieldContextPopover()}
      {renderMultiActionBubble()}
    </>
  );
}
