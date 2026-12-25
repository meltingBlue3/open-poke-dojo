import { CoinSvg } from "@open-poke-dojo/ui";
import type { PreMatchModel } from "./usePreMatchState";

export function PreMatchRpsStage({
  model,
}: {
  model: PreMatchModel & { prompt: NonNullable<PreMatchModel["prompt"]> };
}) {
  const { isMobile, account, dispatchBattleDecision, coinSpinning, seat, view, selfName } = model;
  return (
    <div
      data-testid="prematch-rps-panel"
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
      <div style={{ display: "flex", justifyContent: "center", marginBottom: 14 }}>
        <CoinSvg coinId={account.cosmetics.coinId} size={76} spinning={coinSpinning} />
      </div>
      <div style={{ fontSize: 12.5, fontWeight: 700, color: "var(--blue)" }}>
        赛前猜拳决定先后攻优先权
      </div>
      <h2 style={{ margin: "6px 0 6px", fontSize: 21, fontWeight: 900 }}>{selfName} 请出拳</h2>
      {view.signs.length > 0 && (
        <p
          style={{
            margin: "0 0 12px",
            fontSize: 12.5,
            color: "var(--coral-d)",
            fontWeight: 700,
          }}
        >
          第 {view.signs.length} 轮平局，请重新出拳
        </p>
      )}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: "repeat(3, 1fr)",
          gap: 10,
          marginTop: 14,
        }}
      >
        {(
          [
            { id: "rock", label: "石头" },
            { id: "paper", label: "布" },
            { id: "scissors", label: "剪刀" },
          ] as const
        ).map((item) => (
          <button
            key={item.id}
            type="button"
            data-testid={`rps-${item.id}-btn`}
            onClick={() => void dispatchBattleDecision(seat, { kind: "rps", sign: item.id })}
            style={{
              border: "1.5px solid var(--line)",
              borderRadius: 14,
              padding: "14px 10px",
              backgroundColor: "var(--surface)",
              color: "var(--navy)",
              fontSize: 15,
              fontWeight: 900,
              cursor: "pointer",
            }}
          >
            {item.label}
          </button>
        ))}
      </div>
    </div>
  );
}
