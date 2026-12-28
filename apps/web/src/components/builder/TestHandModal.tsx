import { useEffect } from "react";
import layers from "../screenLayers.module.css";
import { UiIcon } from "@open-poke-dojo/ui";
import { useDojoStore } from "../../services/dojoStore";
import type { BuilderModel } from "./useDeckBuilderState";
import { TestHandStats } from "./TestHandStats";
import { TestHandCards } from "./TestHandCards";
import { TestHandPrizes } from "./TestHandPrizes";

export function TestHandModal({
  model,
}: {
  model: BuilderModel & { testSession: NonNullable<BuilderModel["testSession"]> };
}) {
  const { isMobile, deck, setTestHandOpen, testSession } = model;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      const state = useDojoStore.getState();
      if (state.zoomCard || state.zoomCollection) return;
      setTestHandOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setTestHandOpen]);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="起手 7 张试抽模拟器"
      data-testid="test-hand-modal"
      onClick={() => setTestHandOpen(false)}
      style={{
        position: "fixed",
        inset: 0,
        zIndex: layers.testHandDialog,
        backgroundColor: "rgba(15, 25, 45, 0.7)",
        backdropFilter: "blur(6px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 14,
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: "min(96vw, 760px)",
          maxHeight: "88vh",
          backgroundColor: "var(--surface)",
          borderRadius: 22,
          padding: isMobile ? 16 : 22,
          overflowY: "auto",
          display: "flex",
          flexDirection: "column",
          gap: 16,
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            gap: 8,
          }}
        >
          <div>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 900 }}>起手 7 张试抽模拟器</h2>
            <div style={{ fontSize: 12, color: "var(--ink2)", marginTop: 2 }}>
              {deck.name} · 剩余牌库 {testSession.remainingDeck.length} 张
            </div>
          </div>
          <button
            type="button"
            className="ico-btn"
            aria-label="关闭起手试抽"
            onClick={() => setTestHandOpen(false)}
          >
            <UiIcon name="close" size={18} />
          </button>
        </div>

        <TestHandStats model={model} />
        <TestHandCards model={model} />
        <TestHandPrizes model={model} />
      </div>
    </div>
  );
}
