import { CoinSvg } from "@open-poke-dojo/ui";
import { formatMatchSeatLabel } from "../../../services/dojoStore";
import type { BattleScreenModel } from "./battleBoardModel";

export function renderCoinToast({
  fx,
  activeMatch,
  seatLabelOpts,
  account,
  isPortraitBoard,
}: BattleScreenModel) {
  if (!fx.coinFlip) return null;
  const flips = fx.coinFlip.flips;
  const heads = flips.filter(Boolean).length;
  const tails = flips.length - heads;
  const latestHeads = Boolean(flips[flips.length - 1]);
  const actorLabel = formatMatchSeatLabel(
    fx.coinFlip.seat,
    activeMatch.seatAName,
    activeMatch.seatBName,
    seatLabelOpts,
  );
  const outcomeText =
    flips.length === 1 ? (latestHeads ? "硬币正面" : "硬币反面") : `${heads} 正 ${tails} 反`;
  const outcomeAttr =
    flips.length === 1 ? (latestHeads ? "heads" : "tails") : heads > 0 ? "mixed" : "tails";
  return (
    <div
      key={fx.coinFlip.key}
      className={`coin-flip-toast ${outcomeAttr}`}
      data-testid="coin-flip-toast"
      data-coin-outcome={outcomeAttr}
      role="status"
      aria-live="polite"
    >
      <CoinSvg
        coinId={account.cosmetics.coinId}
        size={isPortraitBoard ? 30 : 36}
        side={latestHeads ? "heads" : "tails"}
        spinning
      />
      <div className="coin-flip-toast-body">
        <div className="coin-flip-toast-meta">
          <span>{actorLabel}</span>
          {fx.coinFlip.card && (
            <>
              <span aria-hidden="true">·</span>
              <b>{fx.coinFlip.card.name}</b>
            </>
          )}
        </div>
        <div className="coin-flip-toast-result">
          <strong>{outcomeText}</strong>
          {flips.length > 1 && (
            <span className="coin-flip-toast-seq">
              {flips.map((f) => (f ? "正" : "反")).join(" / ")}
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
