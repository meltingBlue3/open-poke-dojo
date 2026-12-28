import type { SelectedPairModel } from "./useLobbyState";
import { SoloDeckSlots } from "./SoloDeckSlots";

export function SoloMirrorControls({ model }: { model: SelectedPairModel }) {
  const { setDeckAId, setDeckBId, deckAId, deckBId, isSingleDeckMirror } = model;
  return (
    <div className="lobby-ctrl-box">
      <div className="lobby-ctrl-head">
        <div className="lobby-ctrl-title-group">
          <span className="lobby-ctrl-title">双边 A / B 卡组配置</span>
          {isSingleDeckMirror && (
            <span className="pill lobby-mirror-pill" data-testid="lobby-mirror-badge">
              镜像内战
            </span>
          )}
        </div>
        <div className="lobby-mini-actions">
          <button
            type="button"
            className="lobby-mini-btn"
            data-testid="solo-swap-btn"
            onClick={() => {
              setDeckAId(deckBId);
              setDeckBId(deckAId);
            }}
          >
            ⇄ 互换
          </button>
          <button type="button" className="lobby-mini-btn" onClick={() => setDeckBId(deckAId)}>
            内战镜像
          </button>
        </div>
      </div>

      <SoloDeckSlots model={model} />
    </div>
  );
}
