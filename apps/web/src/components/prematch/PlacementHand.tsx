import { CardFace } from "@open-poke-dojo/ui";
import type { PreMatchModel } from "./usePreMatchState";

export function PlacementHand({
  model,
}: {
  model: PreMatchModel & { prompt: NonNullable<PreMatchModel["prompt"]> };
}) {
  const {
    isMobile,
    setZoomCard,
    catalog,
    selectedActiveRef,
    selectedBenchRefs,
    legalActiveSet,
    legalBenchSet,
    selfPlayer,
    handleToggleHandCard,
  } = model;
  return (
    <div data-testid="prematch-hand" className="pm-hand-grid">
      {(selfPlayer.hand ?? []).map((cardItem) => {
        const entry = catalog[cardItem.print];
        if (!entry) return null;
        const isActivePick = selectedActiveRef === cardItem.ref;
        const isBenchPick = selectedBenchRefs.includes(cardItem.ref);
        const isLegal = legalActiveSet.has(cardItem.ref) || legalBenchSet.has(cardItem.ref);
        return (
          <div
            key={cardItem.ref}
            className={`pm-hand-item ${isActivePick || isBenchPick ? "is-picked" : ""}`.trim()}
          >
            <CardFace
              card={entry}
              width="100%"
              density={isMobile ? "compact" : "medium"}
              playable={isLegal && !isActivePick && !isBenchPick}
              selected={isActivePick || isBenchPick}
              dimmed={!isLegal}
              onClick={() => (isLegal ? handleToggleHandCard(cardItem.ref) : setZoomCard(entry))}
            />
            {isActivePick && <span className="pm-hand-badge active">战斗场</span>}
            {isBenchPick && <span className="pm-hand-badge bench">备战区</span>}
          </div>
        );
      })}
    </div>
  );
}
