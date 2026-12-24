import { UiIcon } from "@open-poke-dojo/ui";
import { describeActionKind } from "../logic/actions";
import type { OverlayAnchors } from "./overlayAnchor";
import type { BattleBoardOverlaysProps } from "./overlayTypes";
export function renderMultiActionBubble(
  {
    mode,
    isMobile,
    onCancelMode,
    onFireAction,
  }: Pick<BattleBoardOverlaysProps, "mode" | "isMobile" | "onCancelMode" | "onFireAction">,
  coords: OverlayAnchors,
) {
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
}
