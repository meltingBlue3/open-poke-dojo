import { CoinSvg } from "@open-poke-dojo/ui";
import type { PreMatchModel } from "./usePreMatchState";

export function PreMatchOrderStage({
  model,
}: {
  model: PreMatchModel & { prompt: NonNullable<PreMatchModel["prompt"]> };
}) {
  const { isMobile, account, dispatchBattleDecision, coinSpinning, seat, selfName } = model;
  return (
    <div data-testid="prematch-order-panel" className="pm-card pm-order-panel">
      <div className="pm-kicker">先手权判定完成</div>
      <h2 className="pm-order-title">{selfName} 赢得先选权</h2>
      <div className="pm-coin-halo large">
        <CoinSvg
          coinId={account.cosmetics.coinId}
          size={isMobile ? 96 : 112}
          spinning={coinSpinning}
        />
      </div>
      <div className="pm-order-actions">
        <button
          type="button"
          data-testid="choose-first-btn"
          onClick={() => dispatchBattleDecision(seat, { kind: "order", choice: "first" })}
          className="btn btn-navy"
        >
          选择先攻
        </button>
        <button
          type="button"
          data-testid="choose-second-btn"
          onClick={() => dispatchBattleDecision(seat, { kind: "order", choice: "second" })}
          className="btn btn-y"
        >
          选择后攻
        </button>
      </div>
    </div>
  );
}
