import { useState, useEffect, useCallback } from "react";
import { useBattleViewportMode } from "../../../hooks/useViewport";
import type { BattleSession } from "../../../services/battleSession";

export function useBattleBoardViewport() {
  const [viewport, setViewport] = useState(() => ({ w: window.innerWidth, h: window.innerHeight }));
  useEffect(() => {
    const resize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener("resize", resize);
    return () => window.removeEventListener("resize", resize);
  }, []);
  const { isTouchInput, isPortraitBoard, forcePureArena } = useBattleViewportMode(viewport);
  const useSheetInspector = isPortraitBoard || forcePureArena;
  return { viewport, isTouchInput, isPortraitBoard, forcePureArena, useSheetInspector };
}
export function useBattleSidebar(
  { battleSidebarCollapsed = false, setBattleSidebarCollapsed }: BattleSession,
  isPortraitBoard: boolean,
  forcePureArena: boolean,
) {
  const [localSidebarCollapsed, setLocalSidebarCollapsed] = useState(false);
  const sidebarCollapsed =
    !isPortraitBoard &&
    (forcePureArena ||
      (setBattleSidebarCollapsed ? Boolean(battleSidebarCollapsed) : localSidebarCollapsed));
  const setSidebarCollapsed = useCallback(
    (next: boolean) => {
      if (setBattleSidebarCollapsed) {
        setBattleSidebarCollapsed(next);
      } else {
        setLocalSidebarCollapsed(next);
      }
    },
    [setBattleSidebarCollapsed],
  );
  return { sidebarCollapsed, setSidebarCollapsed };
}
