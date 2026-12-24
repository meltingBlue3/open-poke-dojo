import { getEntityAtSlot } from "../logic/models";
import type { OverlayAnchors } from "./overlayAnchor";
import type { BattleBoardOverlaysProps } from "./overlayTypes";
export function renderTransferOverlay(
  {
    activePrompt,
    oppPlayer,
    catalog,
    isMobile,
    onSubmitDecision,
  }: Pick<
    BattleBoardOverlaysProps,
    "activePrompt" | "oppPlayer" | "catalog" | "isMobile" | "onSubmitDecision"
  >,
  coords: OverlayAnchors,
  resolvedToSlot: number | null,
) {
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
          <circle cx={from.cx} cy={from.cy} r="6" fill="#2f80ed" stroke="#ffffff" strokeWidth="2" />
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
}
