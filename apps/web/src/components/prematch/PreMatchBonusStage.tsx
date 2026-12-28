import type { PreMatchModel } from "./usePreMatchState";

export function PreMatchBonusStage({
  model,
}: {
  model: PreMatchModel & { prompt: NonNullable<PreMatchModel["prompt"]> };
}) {
  const { dispatchBattleDecision, bonusCount, setBonusCount, seat, prompt } = model;
  return (
    <div data-testid="prematch-bonus-panel" className="pm-card pm-bonus-panel">
      <div className="pm-kicker">重抽补牌阶段</div>
      <h2 className="pm-bonus-title">对手重抽奖励抽牌</h2>
      <p className="pm-bonus-desc">对手触发了 Mulligan，你最多可额外抽取 {prompt.max} 张牌。</p>
      <div className="pm-bonus-grid">
        {Array.from({ length: prompt.max + 1 }).map((_, n) => (
          <button
            key={n}
            type="button"
            onClick={() => setBonusCount(n)}
            className={`pm-bonus-count-btn ${bonusCount === n ? "is-selected" : ""}`.trim()}
          >
            {n}
          </button>
        ))}
      </div>
      <button
        type="button"
        data-testid="confirm-bonus-btn"
        className="pm-bonus-confirm-btn"
        onClick={() => dispatchBattleDecision(seat, { kind: "bonus", count: bonusCount })}
      >
        确认抽取 {bonusCount} 张
      </button>
    </div>
  );
}
