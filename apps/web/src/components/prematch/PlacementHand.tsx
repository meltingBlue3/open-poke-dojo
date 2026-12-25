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
    <div
      data-testid="prematch-hand"
      style={{
        display: "grid",
        gridTemplateColumns: isMobile ? "repeat(4,minmax(0,1fr))" : "repeat(7,minmax(0,1fr))",
        justifyContent: "center",
        flexWrap: "wrap",
        gap: isMobile ? 6 : 10,
      }}
    >
      {(selfPlayer.hand ?? []).map((cardItem) => {
        const entry = catalog[cardItem.print];
        if (!entry) return null;
        const isActivePick = selectedActiveRef === cardItem.ref;
        const isBenchPick = selectedBenchRefs.includes(cardItem.ref);
        const isLegal = legalActiveSet.has(cardItem.ref) || legalBenchSet.has(cardItem.ref);
        return (
          <div
            key={cardItem.ref}
            style={{
              position: "relative",
              transform: isActivePick || isBenchPick ? "translateY(-8px)" : "none",
              transition: "transform 0.18s ease",
            }}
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
            {isActivePick && (
              <span
                style={{
                  position: "absolute",
                  top: -8,
                  left: "50%",
                  transform: "translateX(-50%)",
                  backgroundColor: "var(--mint-d)",
                  color: "#ffffff",
                  fontSize: 10,
                  fontWeight: 800,
                  padding: "2px 7px",
                  borderRadius: 999,
                  whiteSpace: "nowrap",
                }}
              >
                战斗场
              </span>
            )}
            {isBenchPick && (
              <span
                style={{
                  position: "absolute",
                  top: -8,
                  left: "50%",
                  transform: "translateX(-50%)",
                  backgroundColor: "var(--blue)",
                  color: "#ffffff",
                  fontSize: 10,
                  fontWeight: 800,
                  padding: "2px 7px",
                  borderRadius: 999,
                  whiteSpace: "nowrap",
                }}
              >
                备战区
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
