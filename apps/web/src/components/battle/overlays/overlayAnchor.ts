import { useLayoutEffect, useState } from "react";
import type { BattleBoardOverlaysProps } from "./overlayTypes";

export interface AnchorCoords {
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

export function useOverlayAnchors({
  boardRef,
  mode,
  activePrompt,
  selfPlayer,
  oppPlayer,
  envelope,
  transferSourceSlot,
  transferTargetSlot,
  transferHoverSlot,
  isMobile,
  scale = 1,
}: Pick<
  BattleBoardOverlaysProps,
  | "boardRef"
  | "mode"
  | "activePrompt"
  | "selfPlayer"
  | "oppPlayer"
  | "envelope"
  | "transferSourceSlot"
  | "transferTargetSlot"
  | "transferHoverSlot"
  | "isMobile"
  | "scale"
>) {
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
  return { coords, resolvedToSlot };
}
export type OverlayAnchors = ReturnType<typeof useOverlayAnchors>["coords"];
