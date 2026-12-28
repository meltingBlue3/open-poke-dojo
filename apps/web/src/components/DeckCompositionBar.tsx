export interface DeckCompositionBarProps {
  pokemon: number;
  trainer: number;
  energy: number;
  total?: number | undefined;
  compact?: boolean | undefined;
  showBar?: boolean | undefined;
  showLegend?: boolean | undefined;
}

/**
 * Unified site-wide Pokémon / Trainer / Energy ratio bar & colored-dot legend.
 * Colors: Blue = 宝可梦, Yellow = 训练家, Coral-Red = 能量.
 * Widths scale proportionally against the 60-card deck target so incomplete drafts
 * accurately convey remaining progress.
 */
export function DeckCompositionBar({
  pokemon,
  trainer,
  energy,
  total,
  compact = false,
  showBar = true,
  showLegend = true,
}: DeckCompositionBarProps) {
  const sum = total ?? pokemon + trainer + energy;
  const denom = Math.max(60, sum);
  const pPct = (pokemon / denom) * 100;
  const tPct = (trainer / denom) * 100;
  const ePct = (energy / denom) * 100;

  return (
    <div className={compact ? "dk-comp dk-comp-compact" : "dk-comp"}>
      {showBar && (
        <div
          className="dk-ratio"
          role="img"
          aria-label={`构成：宝可梦 ${pokemon} 张，训练家 ${trainer} 张，能量 ${energy} 张`}
        >
          {pokemon > 0 && <i className="p" style={{ width: `${pPct}%` }} />}
          {trainer > 0 && <i className="t" style={{ width: `${tPct}%` }} />}
          {energy > 0 && <i className="e" style={{ width: `${ePct}%` }} />}
        </div>
      )}
      {showLegend && (
        <div className="dk-nums">
          <span>
            <i className="p" aria-hidden="true" />
            {compact ? `宝 ${pokemon}` : `宝可梦 ${pokemon}`}
          </span>
          <span>
            <i className="t" aria-hidden="true" />
            {compact ? `训 ${trainer}` : `训练家 ${trainer}`}
          </span>
          <span>
            <i className="e" aria-hidden="true" />
            {compact ? `能 ${energy}` : `能量 ${energy}`}
          </span>
        </div>
      )}
    </div>
  );
}
