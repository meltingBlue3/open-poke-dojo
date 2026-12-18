import type { CardCatalogEntry } from "@open-poke-dojo/cards";
import { CardFace } from "@open-poke-dojo/ui";

export interface DeckFanCoverProps {
  cards: CardCatalogEntry[];
  cardWidth?: number;
  height?: number;
  onCardClick?: (card: CardCatalogEntry) => void;
}

export function DeckFanCover({
  cards,
  cardWidth = 72,
  height = 112,
  onCardClick,
}: DeckFanCoverProps) {
  const trio = cards.slice(0, 3);
  const angles = [-13, 0, 13];
  const offsetsX = [-cardWidth * 0.48, 0, cardWidth * 0.48];
  const offsetsY = [8, 0, 8];

  return (
    <div
      style={{
        position: "relative",
        height,
        width: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {trio.map((card, idx) => (
        <div
          key={`${card.printId}-${idx}`}
          style={{
            position: "absolute",
            left: "50%",
            top: "50%",
            transform: `translate(calc(-50% + ${offsetsX[idx]!}px), calc(-50% + ${offsetsY[idx]!}px)) rotate(${angles[idx]!}deg)`,
            zIndex: idx === 1 ? 3 : idx === 0 ? 1 : 2,
          }}
        >
          <CardFace
            card={card}
            width={cardWidth}
            density={cardWidth < 68 ? "micro" : "compact"}
            onClick={onCardClick ? () => onCardClick(card) : undefined}
          />
        </div>
      ))}
    </div>
  );
}
