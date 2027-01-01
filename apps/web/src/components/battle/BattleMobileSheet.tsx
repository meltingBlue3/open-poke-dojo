import {
  useRef,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from "react";
import { UiIcon, type CardPresentation } from "@open-poke-dojo/ui";
import type { BattleLogEntry } from "../../services/matchView";
import type { BattleCatalog } from "../../utils/battleHud";
import { BattleLogSection } from "./BattleInspectorPanel";

export interface BattleMobileSheetProps {
  catalog: BattleCatalog;
  logs: readonly BattleLogEntry[];
  logFilter: string;
  onChangeLogFilter: (next: string) => void;
  sidebarTab: "detail" | "log";
  onChangeSidebarTab: (tab: "detail" | "log") => void;
  onClose: () => void;
  inspectorEl: ReactNode;
  onZoomCard: (card: CardPresentation) => void;
}

interface SwipeGestureState {
  id: number;
  x: number;
  y: number;
  lastY: number;
  time: number;
  velocity: number;
  active: boolean;
}

function useMobileSheetSwipe(onClose: () => void) {
  const sheetRef = useRef<HTMLDivElement | null>(null);
  const backdropRef = useRef<HTMLDivElement | null>(null);
  const sheetSwipe = useRef<SwipeGestureState | null>(null);
  const blockSheetClick = useRef(false);

  const finishSheetSwipe = (e: ReactPointerEvent<HTMLDivElement>, commit: boolean) => {
    const g = sheetSwipe.current;
    if (!g || g.id !== e.pointerId) return;
    sheetSwipe.current = null;
    if (!g.active) return;
    const sheet = sheetRef.current;
    const backdrop = backdropRef.current;
    sheet?.style.removeProperty("transform");
    sheet?.style.removeProperty("transition");
    backdrop?.style.removeProperty("background-color");
    blockSheetClick.current = true;
    if (commit && (e.clientY - g.y > 64 || g.velocity > 0.45)) {
      onClose();
    }
  };

  const dragProps = {
    onPointerDown(e: ReactPointerEvent<HTMLDivElement>) {
      if (!e.isPrimary || e.button !== 0) return;
      blockSheetClick.current = false;
      sheetSwipe.current = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        lastY: e.clientY,
        time: e.timeStamp,
        velocity: 0,
        active: false,
      };
    },
    onPointerMove(e: ReactPointerEvent<HTMLDivElement>) {
      const g = sheetSwipe.current;
      if (!g || g.id !== e.pointerId) return;
      const dy = Math.max(0, e.clientY - g.y);
      if (!g.active) {
        if (Math.abs(e.clientX - g.x) > 10 && Math.abs(e.clientX - g.x) > dy) {
          sheetSwipe.current = null;
          return;
        }
        if (dy < 10) return;
        e.currentTarget.setPointerCapture(g.id);
        g.active = true;
      }
      g.velocity =
        g.velocity * 0.5 + ((e.clientY - g.lastY) / Math.max(8, e.timeStamp - g.time)) * 0.5;
      g.time = e.timeStamp;
      g.lastY = e.clientY;
      const sheet = sheetRef.current;
      const backdrop = backdropRef.current;
      if (sheet) {
        sheet.style.transition = "none";
        sheet.style.transform = `translateY(${dy}px)`;
        if (backdrop) {
          const alpha = 0.5 * Math.max(0, 1 - dy / Math.max(1, sheet.offsetHeight));
          backdrop.style.backgroundColor = `rgba(15, 25, 45, ${alpha})`;
        }
      }
    },
    onPointerUp: (e: ReactPointerEvent<HTMLDivElement>) => finishSheetSwipe(e, true),
    onPointerCancel: (e: ReactPointerEvent<HTMLDivElement>) => finishSheetSwipe(e, false),
    onClickCapture(e: ReactMouseEvent<HTMLDivElement>) {
      if (blockSheetClick.current && e.detail) {
        e.preventDefault();
        e.stopPropagation();
        blockSheetClick.current = false;
      }
    },
  };

  return { sheetRef, backdropRef, dragProps };
}

export function BattleMobileSheet({
  catalog,
  logs,
  logFilter,
  onChangeLogFilter,
  sidebarTab,
  onChangeSidebarTab,
  onClose,
  inspectorEl,
  onZoomCard,
}: BattleMobileSheetProps) {
  const { sheetRef, backdropRef, dragProps } = useMobileSheetSwipe(onClose);

  return (
    <div ref={backdropRef} className="mobile-sheet-backdrop" onClick={onClose}>
      <div
        ref={sheetRef}
        className="mobile-battle-sheet"
        data-testid="mobile-battle-sheet"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mobile-sheet-top" {...dragProps}>
          <div className="mobile-sheet-handle" aria-hidden="true" />
          <div className="mobile-sheet-hd">
            <div className="mobile-sheet-tabs">
              {(["detail", "log"] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  className={`mobile-sheet-tab ${sidebarTab === t ? "active" : ""}`.trim()}
                  onClick={() => onChangeSidebarTab(t)}
                >
                  {t === "detail" ? "卡面与附着" : "对局日志"}
                </button>
              ))}
            </div>
            <div className="mobile-sheet-actions">
              <button
                type="button"
                className="mobile-sheet-close"
                data-testid="mobile-battle-sheet-close"
                aria-label="关闭操作面板"
                onClick={onClose}
              >
                <UiIcon name="close" size={18} />
              </button>
            </div>
          </div>
        </div>
        <div
          className={`mobile-sheet-body ${sidebarTab === "log" ? "is-log" : "is-detail"}`.trim()}
        >
          {sidebarTab === "detail" ? (
            <div className="mobile-sheet-detail">{inspectorEl}</div>
          ) : (
            <div className="mobile-sheet-log">
              <BattleLogSection
                logs={logs}
                filter={logFilter}
                catalog={catalog}
                onChangeFilter={onChangeLogFilter}
                onZoomCard={onZoomCard}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
