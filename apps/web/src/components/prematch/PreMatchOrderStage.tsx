import { CoinSvg, DecisionActions } from "@open-poke-dojo/ui";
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
      <DecisionActions
        mode="symmetric"
        layout="grid"
        className="pm-order-actions"
        options={[
          {
            key: "first",
            label: "选择先攻",
            testId: "choose-first-btn",
            onClick: () => dispatchBattleDecision(seat, { kind: "order", choice: "first" }),
          },
          {
            key: "second",
            label: "选择后攻",
            testId: "choose-second-btn",
            onClick: () => dispatchBattleDecision(seat, { kind: "order", choice: "second" }),
          },
        ]}
      />
    </div>
  );
}
