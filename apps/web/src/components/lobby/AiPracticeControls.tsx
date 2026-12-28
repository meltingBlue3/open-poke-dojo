import type { LobbyModel } from "./useLobbyState";
import { AiDeckPicker } from "./AiDeckPicker";

export function AiPracticeControls({ model }: { model: LobbyModel }) {
  const { decks, format, setDeckBId, aiDifficulty, setAiDifficulty, deckBId, isSingleDeckMirror } =
    model;
  return (
    <div className="lobby-ctrl-box">
      <div className="lobby-ctrl-head">
        <span className="lobby-ctrl-title">AI 对手与难度</span>
        {isSingleDeckMirror && (
          <span className="pill lobby-mirror-pill" data-testid="lobby-mirror-badge">
            镜像内战
          </span>
        )}
      </div>

      <div className="lobby-two-col">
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
            className={`lobby-ai-diff-btn ${aiDifficulty === opt.id ? "is-active" : ""}`}
            onClick={() => setAiDifficulty(opt.id)}
          >
            <div className="lobby-ai-diff-label">{opt.label}</div>
            <div className="lobby-ai-diff-sub">{opt.sub}</div>
          </button>
        ))}
      </div>

      <AiDeckPicker decks={decks} format={format} selectedDeckId={deckBId} onSelect={setDeckBId} />
    </div>
  );
}
