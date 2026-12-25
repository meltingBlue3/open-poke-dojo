import { CoinSvg } from "@open-poke-dojo/ui";
import type { PreMatchModel } from "./usePreMatchState";

export function PreMatchOrderStage({
  model,
}: {
  model: PreMatchModel & { prompt: NonNullable<PreMatchModel["prompt"]> };
}) {
  const { isMobile, account, dispatchBattleDecision, coinSpinning, seat, selfName } = model;
  return (
    <div
      data-testid="prematch-order-panel"
      style={{
        width: "min(92vw, 360px)",
        backgroundColor: "rgba(255,255,255,0.95)",
        color: "var(--navy)",
        borderRadius: isMobile ? 22 : 28,
        padding: isMobile ? 20 : 28,
        textAlign: "center",
        boxShadow: "0 20px 50px rgba(27,42,74,0.22)",
      }}
    >
      <h2 style={{ fontSize: 21, fontWeight: 900, marginBottom: 18 }}>{selfName} 赢得先选权</h2>
      <div style={{ display: "flex", justifyContent: "center", marginBottom: 22 }}>
        <CoinSvg
          coinId={account.cosmetics.coinId}
          size={isMobile ? 104 : 120}
          spinning={coinSpinning}
        />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10 }}>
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
