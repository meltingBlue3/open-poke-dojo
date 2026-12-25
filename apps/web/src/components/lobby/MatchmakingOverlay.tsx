import layers from "../screenLayers.module.css";
import { UiIcon } from "@open-poke-dojo/ui";
import { formatLabel } from "../../utils/deckHelpers";
import type { LobbyModel } from "./useLobbyState";

export function MatchmakingOverlay({ model }: { model: LobbyModel }) {
  const { startMatch, leaveMatchmaking, format, matchingSec, deckA, deckB } = model;
  return (
    <div
      role="dialog"
      aria-modal="true"
      data-testid="matchmaking-radar-overlay"
      style={{
        position: "fixed",
        inset: 0,
        zIndex: layers.screenDialog,
        backgroundColor: "rgba(15,25,45,0.68)",
        backdropFilter: "blur(8px)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 18,
      }}
    >
      <div
        style={{
          width: "min(92vw, 390px)",
          backgroundColor: "var(--surface)",
          borderRadius: 22,
          padding: 24,
          textAlign: "center",
        }}
      >
        <div
          className="opd-active-turn-ring"
          style={{
            width: 68,
            height: 68,
            borderRadius: "9999px",
            margin: "0 auto 14px",
            backgroundColor: "var(--navy)",
            color: "var(--yellow)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
          }}
        >
          <UiIcon name="wifi" size={28} />
        </div>
        <h3 style={{ margin: 0, fontSize: 18, fontWeight: 900 }}>正在匹配切磋对手...</h3>
        <p style={{ margin: "6px 0 0", fontSize: 13, color: "var(--ink2)" }}>
          {formatLabel(format)} · {deckA?.name ?? "卡组"} · 已等待 {matchingSec}s
        </p>
        <div style={{ display: "flex", gap: 8, marginTop: 18 }}>
          <button
            type="button"
            data-testid="cancel-matchmaking-btn"
            onClick={leaveMatchmaking}
            style={{
              flex: 1,
              border: "1.5px solid var(--line)",
              borderRadius: 12,
              padding: "10px 14px",
              backgroundColor: "var(--surface)",
              color: "var(--navy)",
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            取消匹配
          </button>
          <button
            type="button"
            onClick={() => {
              leaveMatchmaking();
              if (!deckA || !deckB) return;
              startMatch({
                mode: "ai_practice",
                format,
                deckAId: deckA.id,
                deckBId: deckB.id,
                aiDifficulty: "tactical",
              });
            }}
            style={{
              flex: 1,
              border: "none",
              borderRadius: 12,
              padding: "10px 14px",
              backgroundColor: "var(--yellow)",
              color: "var(--navy)",
              fontWeight: 900,
              cursor: "pointer",
            }}
          >
            立即开局（AI 对手）
          </button>
        </div>
      </div>
    </div>
  );
}
