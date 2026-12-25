import type { PreMatchModel } from "./usePreMatchState";

export function PreMatchBonusStage({
  model,
}: {
  model: PreMatchModel & { prompt: NonNullable<PreMatchModel["prompt"]> };
}) {
  const { dispatchBattleDecision, bonusCount, setBonusCount, seat, prompt } = model;
  return (
    <div
      data-testid="prematch-bonus-panel"
      style={{
        width: "min(92vw, 440px)",
        backgroundColor: "rgba(255,255,255,0.95)",
        color: "var(--navy)",
        borderRadius: 22,
        padding: 24,
        textAlign: "center",
        boxShadow: "0 18px 46px rgba(27,42,74,0.18)",
      }}
    >
      <h2 style={{ margin: 0, fontSize: 19, fontWeight: 900 }}>对手重抽奖励抽牌</h2>
      <p style={{ margin: "6px 0 16px", fontSize: 13, color: "var(--ink2)" }}>
        对手触发了 Mulligan，你最多可额外抽取 {prompt.max} 张牌。
      </p>
      <div
        style={{
          display: "flex",
          justifyContent: "center",
          gap: 8,
          flexWrap: "wrap",
          marginBottom: 18,
        }}
      >
        {Array.from({ length: prompt.max + 1 }).map((_, n) => (
          <button
            key={n}
            type="button"
            onClick={() => setBonusCount(n)}
            style={{
              minWidth: 44,
              height: 44,
              borderRadius: 12,
              border: bonusCount === n ? "2.5px solid var(--navy)" : "1px solid var(--line)",
              backgroundColor: bonusCount === n ? "var(--yellow)" : "var(--surface)",
              color: "var(--navy)",
              fontSize: 15,
              fontWeight: 900,
              cursor: "pointer",
            }}
          >
            {n}
          </button>
        ))}
      </div>
      <button
        type="button"
        data-testid="confirm-bonus-btn"
        onClick={() => dispatchBattleDecision(seat, { kind: "bonus", count: bonusCount })}
        style={{
          width: "100%",
          border: "none",
          borderRadius: 12,
          padding: "11px 16px",
          backgroundColor: "var(--navy)",
          color: "#ffffff",
          fontWeight: 800,
          fontSize: 14,
          cursor: "pointer",
        }}
      >
        确认抽取 {bonusCount} 张
      </button>
    </div>
  );
}
