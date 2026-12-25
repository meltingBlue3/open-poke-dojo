import layers from "../screenLayers.module.css";
import { UiIcon } from "@open-poke-dojo/ui";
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
  return (
    <div
      role="dialog"
      aria-modal="true"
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
            onClick={() => setTestHandOpen(false)}
            style={{ border: "none", background: "none", cursor: "pointer" }}
          >
            <UiIcon name="close" size={20} />
          </button>
        </div>

        {/* Stats Bar */}
        <TestHandStats model={model} />

        {/* Hand Cards */}
        <TestHandCards model={model} />

        {/* 6 Prize Cards with Reveal Toggle */}
        <TestHandPrizes model={model} />
      </div>
    </div>
  );
}
