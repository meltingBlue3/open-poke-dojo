import type { ReactElement } from "react";
import { EmbraceBanner } from "../EmbraceControls";
import { getEntityAtSlot, type BoardInteractionMode } from "../logic/models";
import type { BoardGuideBannerProps } from "./overlayTypes";
import { renderBoardPromptBanner } from "./BoardPromptBanner";

function renderRetreatBanner({
  retreatAnalysis,
  onCancelMode,
}: Pick<BoardGuideBannerProps, "retreatAnalysis" | "onCancelMode">) {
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
function renderCandyBanner(
  {
    catalog,
    selfPlayer,
    onSetMode,
    onCancelMode,
  }: Pick<BoardGuideBannerProps, "catalog" | "selfPlayer" | "onSetMode" | "onCancelMode">,
  mode: Extract<BoardInteractionMode, { kind: "candy" }>,
) {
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
function renderHandTargetBanner(
  {
    catalog,
    useSheetInspector,
    onOpenMobileInspector,
    onCancelMode,
  }: Pick<
    BoardGuideBannerProps,
    "catalog" | "useSheetInspector" | "onOpenMobileInspector" | "onCancelMode"
  >,
  selected: Extract<BoardGuideBannerProps["selected"], { kind: "hand" }>,
) {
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
function renderHandoffBanner({
  oppSeat,
  oppName,
  commandPending,
  onSwitchSeat,
}: Pick<BoardGuideBannerProps, "oppSeat" | "oppName" | "commandPending" | "onSwitchSeat">) {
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
export function renderBoardGuideBanner(props: BoardGuideBannerProps): ReactElement | null {
  const {
    isMobile,
    isTouchInput = isMobile,
    useSheetInspector = isMobile,
    isSpectator,
    envelope,
    catalog,
    selfPlayer,
    mode,
    selected,
    activePrompt,
    discardPsychicCount,
    validHandTargetCount,
    otherSeatPending,
    onCancelMode,
  } = props;
  if (activePrompt) return renderBoardPromptBanner({ ...props, isTouchInput }, activePrompt);
  if (mode.kind === "retreat") return renderRetreatBanner(props);
  if (mode.kind === "embrace") {
    return (
      <EmbraceBanner
        catalog={catalog}
        selfPlayer={selfPlayer}
        sourceSlot={mode.sourceSlot}
        discardPsychicCount={discardPsychicCount}
        onCancelMode={onCancelMode}
      />
    );
  }
  if (mode.kind === "candy") return renderCandyBanner(props, mode);
  if (selected?.kind === "hand" && validHandTargetCount > 0)
    return renderHandTargetBanner({ ...props, useSheetInspector }, selected);
  if (!isSpectator && envelope.mode === "solo_mirror" && otherSeatPending)
    return renderHandoffBanner(props);
  return null;
}
