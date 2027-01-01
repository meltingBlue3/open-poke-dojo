import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import { bindHorizontalWheel, CardFace, type CardPresentation } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../../utils/battleHud";

function ProvisionalCoinBadge({ isHeads, index }: { isHeads: boolean; index: number }) {
  return (
    <div
      className={`provisional-coin ${isHeads ? "heads" : "tails"}`}
      data-testid={`provisional-coin-${index}`}
      data-coin-face={isHeads ? "heads" : "tails"}
      aria-label={isHeads ? "正面" : "反面"}
    >
      <svg viewBox="0 0 48 48" width="44" height="44" aria-hidden="true">
        <circle
          cx="24"
          cy="24"
          r="21"
          fill={isHeads ? "#ffc93c" : "#475569"}
          stroke="#ffffff"
          strokeWidth="2.5"
        />
        <circle
          cx="24"
          cy="24"
          r="17"
          fill="none"
          stroke={isHeads ? "#b47808" : "#cbd5e1"}
          strokeWidth="1.2"
          strokeDasharray="2.5 2.5"
        />
        {isHeads ? (
          <>
            <path d="M12 24A12 12 0 0 1 36 24Z" fill="#e04f33" />
            <path d="M12 24A12 12 0 0 0 36 24Z" fill="#ffffff" />
            <line x1="11.5" y1="24" x2="36.5" y2="24" stroke="#1b2a4a" strokeWidth="2.4" />
            <circle cx="24" cy="24" r="4" fill="#ffffff" stroke="#1b2a4a" strokeWidth="2" />
          </>
        ) : (
          <>
            <polygon
              points="24,11 35,24 24,37 13,24"
              fill="none"
              stroke="#e2e8f0"
              strokeWidth="2.2"
            />
            <polygon points="24,17 30,24 24,31 18,24" fill="#1e293b" />
            <circle cx="24" cy="24" r="2.6" fill="#e2e8f0" />
          </>
        )}
      </svg>
      <span>{isHeads ? "正面" : "反面"}</span>
    </div>
  );
}

export function PromptPreview({
  envelope,
  catalog,
  onZoomCard,
}: {
  envelope: BattleViewEnvelope;
  catalog: BattleCatalog;
  onZoomCard?: ((card: CardPresentation) => void) | undefined;
}) {
  const viewingCards = envelope.view.viewing ?? null;
  const provisionalCoins = envelope.view.provisionalCoins ?? null;
  const headsCount = provisionalCoins ? provisionalCoins.filter(Boolean).length : 0;
  if (!viewingCards?.length && !provisionalCoins?.length) return null;

  return (
    <>
      {viewingCards && viewingCards.length > 0 && (
        <div className="prompt-viewing-wrap">
          <div className="prompt-section-label blue">
            当前公开检视的手牌 ({viewingCards.length})
          </div>
          <div ref={bindHorizontalWheel} className="prompt-viewing-row">
            {viewingCards.map((pid, idx) => {
              const c = catalog[pid];
              if (!c) return null;
              return (
                <CardFace
                  key={`${pid}-${idx}`}
                  card={c}
                  width={68}
                  density="micro"
                  onClick={() => onZoomCard?.(c)}
                />
              );
            })}
          </div>
        </div>
      )}

      {provisionalCoins && provisionalCoins.length > 0 && (
        <div className="provisional-coins-stage" data-testid="provisional-coins-stage">
          <div className="provisional-coins-row">
            {provisionalCoins.map((isHeads, idx) => (
              <ProvisionalCoinBadge key={idx} isHeads={isHeads} index={idx} />
            ))}
          </div>
          <div className="provisional-coins-summary">
            共 {provisionalCoins.length} 枚 · {headsCount} 正 /{" "}
            {provisionalCoins.length - headsCount} 反
          </div>
        </div>
      )}
    </>
  );
}
