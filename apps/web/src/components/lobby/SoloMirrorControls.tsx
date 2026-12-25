import type { SelectedPairModel } from "./useLobbyState";
import { SoloDeckSlots } from "./SoloDeckSlots";

export function SoloMirrorControls({ model }: { model: SelectedPairModel }) {
  const { setDeckAId, setDeckBId, deckAId, deckBId, isSingleDeckMirror } = model;
  return (
    <div
      style={{
        backgroundColor: "var(--surface2)",
        borderRadius: 14,
        padding: 12,
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 6,
        }}
      >
        <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
          <span style={{ fontSize: 12.5, fontWeight: 800 }}>双边 A / B 卡组配置</span>
          {isSingleDeckMirror && (
            <span
              className="pill"
              data-testid="lobby-mirror-badge"
              style={{ background: "#e9f1ff", color: "var(--blue)", fontSize: 11 }}
            >
              镜像内战
            </span>
          )}
        </div>
        <div style={{ display: "flex", gap: 6 }}>
          <button
            type="button"
            data-testid="solo-swap-btn"
            onClick={() => {
              setDeckAId(deckBId);
              setDeckBId(deckAId);
            }}
            style={{
              border: "1px solid var(--line)",
              borderRadius: 8,
              padding: "4px 8px",
              backgroundColor: "var(--surface)",
              color: "var(--navy)",
              fontSize: 12,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            ⇄ 互换
          </button>
          <button
            type="button"
            onClick={() => setDeckBId(deckAId)}
            style={{
              border: "1px solid var(--line)",
              borderRadius: 8,
              padding: "4px 8px",
              backgroundColor: "var(--surface)",
              color: "var(--navy)",
              fontSize: 12,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            内战镜像
          </button>
        </div>
      </div>

      <SoloDeckSlots model={model} />
    </div>
  );
}
