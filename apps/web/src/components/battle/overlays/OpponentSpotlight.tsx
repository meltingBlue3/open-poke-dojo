import { CardFace } from "@open-poke-dojo/ui";
import type { BattleBoardOverlaysProps } from "./overlayTypes";
export function renderOpponentSpotlight({
  spotlight,
  isMobile,
  onZoomCard,
}: Pick<BattleBoardOverlaysProps, "spotlight" | "isMobile" | "onZoomCard">) {
  if (!spotlight) return null;
  return (
    <button
      key={spotlight.key}
      type="button"
      className="spot"
      data-testid="opponent-spotlight"
      onClick={() => onZoomCard(spotlight.card)}
    >
      <div className="spot-thumb">
        <CardFace card={spotlight.card} width={isMobile ? 34 : 58} density="micro" />
      </div>
      <div className="spot-meta">
        <div className="spot-tag">{spotlight.tag}</div>
        <div className="spot-name">{spotlight.title}</div>
        {spotlight.sub && <div className="spot-sub">{spotlight.sub}</div>}
      </div>
    </button>
  );
}
