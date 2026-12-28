import { CoinSvg } from "@open-poke-dojo/ui";
import type { PreMatchModel } from "./usePreMatchState";

function RpsGlyph({ sign }: { sign: "rock" | "paper" | "scissors" }) {
  if (sign === "rock") {
    return (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <polygon points="12 3 20 8.5 18 18.5 6 18.5 4 8.5" strokeLinejoin="round" />
      </svg>
    );
  }
  if (sign === "paper") {
    return (
      <svg
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
      >
        <rect x="5" y="4" width="14" height="16" rx="2.5" />
        <line x1="8.5" y1="9" x2="15.5" y2="9" strokeLinecap="round" />
        <line x1="8.5" y1="13" x2="15.5" y2="13" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
    >
      <circle cx="7.5" cy="17.5" r="2.5" />
      <circle cx="16.5" cy="17.5" r="2.5" />
      <line x1="9.2" y1="15.4" x2="17.5" y2="5.5" strokeLinecap="round" />
      <line x1="14.8" y1="15.4" x2="6.5" y2="5.5" strokeLinecap="round" />
    </svg>
  );
}

export function PreMatchRpsStage({
  model,
}: {
  model: PreMatchModel & { prompt: NonNullable<PreMatchModel["prompt"]> };
}) {
  const { account, dispatchBattleDecision, coinSpinning, seat, view, selfName } = model;
  return (
    <div data-testid="prematch-rps-panel" className="pm-card pm-rps-panel">
      <div className="pm-coin-halo">
        <CoinSvg coinId={account.cosmetics.coinId} size={74} spinning={coinSpinning} />
      </div>
      <div className="pm-kicker">赛前猜拳决定先后攻优先权</div>
      <h2 className="pm-stage-title">{selfName} 请出拳</h2>
      {view.signs.length > 0 && (
        <p className="pm-tie-notice">第 {view.signs.length} 轮平局，请重新出拳</p>
      )}
      <div className="pm-rps-grid">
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
            className="pm-rps-btn"
            data-testid={`rps-${item.id}-btn`}
            onClick={() => void dispatchBattleDecision(seat, { kind: "rps", sign: item.id })}
          >
            <span className="pm-rps-icon" aria-hidden="true">
              <RpsGlyph sign={item.id} />
            </span>
            <span>{item.label}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
