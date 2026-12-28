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
      className="lobby-matchmaking-shade"
    >
      <div className="lobby-matchmaking-card">
        <div className="lobby-matchmaking-radar opd-active-turn-ring">
          <UiIcon name="wifi" size={28} />
        </div>
        <h3>正在匹配切磋对手...</h3>
        <p>
          {formatLabel(format)} · {deckA?.name ?? "卡组"} · 已等待 {matchingSec}s
        </p>
        <div className="lobby-matchmaking-actions">
          <button
            type="button"
            className="btn btn-line"
            data-testid="cancel-matchmaking-btn"
            onClick={leaveMatchmaking}
          >
            取消匹配
          </button>
          <button
            type="button"
            className="btn btn-y"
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
          >
            立即开局（AI 对手）
          </button>
        </div>
      </div>
    </div>
  );
}
