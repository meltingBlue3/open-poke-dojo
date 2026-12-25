import { formatLabel } from "../../utils/deckHelpers";
import type { LobbyModel } from "./useLobbyState";

export function AiPracticeControls({ model }: { model: LobbyModel }) {
  const { decks, setDeckBId, aiDifficulty, setAiDifficulty, deckBId, isSingleDeckMirror } = model;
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
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
        <span style={{ fontSize: 12.5, fontWeight: 800 }}>AI 对手与难度</span>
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
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}>
        {(
          [
            { id: "beginner", label: "入门 AI", sub: "基础节奏练习" },
            { id: "tactical", label: "战术 AI", sub: "优先展开与进化" },
          ] as const
        ).map((opt) => (
          <button
            key={opt.id}
            type="button"
            data-testid={`ai-diff-${opt.id}`}
            onClick={() => setAiDifficulty(opt.id)}
            style={{
              border: aiDifficulty === opt.id ? "2px solid var(--navy)" : "1px solid var(--line)",
              borderRadius: 10,
              padding: "8px 10px",
              backgroundColor: "var(--surface)",
              textAlign: "left",
              cursor: "pointer",
            }}
          >
            <div style={{ fontSize: 13, fontWeight: 800 }}>{opt.label}</div>
            <div style={{ fontSize: 11, color: "var(--ink2)" }}>{opt.sub}</div>
          </button>
        ))}
      </div>
      <label
        style={{
          fontSize: 12,
          fontWeight: 700,
          color: "var(--ink2)",
          display: "flex",
          flexDirection: "column",
          gap: 4,
        }}
      >
        AI 使用卡组
        <select
          className="field-control field-control-compact"
          value={deckBId}
          onChange={(e) => setDeckBId(e.target.value)}
          style={{ borderRadius: 9, fontWeight: 600 }}
        >
          {decks.map((d) => (
            <option key={d.id} value={d.id}>
              {d.name}（{formatLabel(d.format)}）
            </option>
          ))}
        </select>
      </label>
    </div>
  );
}
