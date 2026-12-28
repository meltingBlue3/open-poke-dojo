import { CardFace } from "@open-poke-dojo/ui";
import { formatLabel } from "../../utils/deckHelpers";
import { DeckCompositionBar } from "../DeckCompositionBar";
import type { DeckDetailModel } from "./useLobbyState";

export function DeckCardBreakdown({ model }: { model: DeckDetailModel }) {
  const { setZoomCard, format, inspectedDeck, inspectedBreakdown } = model;
  if (inspectedDeck.format !== format) {
    return (
      <p className="lobby-format-mismatch-note">
        切换至{formatLabel(inspectedDeck.format)}以查看对应的生效卡牌。
      </p>
    );
  }
  return (
    <>
      <DeckCompositionBar
        pokemon={inspectedBreakdown.pokemon}
        trainer={inspectedBreakdown.trainer}
        energy={inspectedBreakdown.energy}
        total={inspectedBreakdown.total}
      />

      {(
        [
          { title: "宝可梦", list: inspectedBreakdown.pokemonEntries },
          { title: "训练家", list: inspectedBreakdown.trainerEntries },
          { title: "能量", list: inspectedBreakdown.energyEntries },
        ] as const
      ).map((group) => (
        <div key={group.title}>
          <div className="lobby-group-title">
            {group.title} ({group.list.reduce((s, e) => s + e.count, 0)})
          </div>
          <div className="lobby-card-thumbs">
            {group.list.map(({ card, count }) => (
              <div key={card.printId} className="lobby-card-thumb">
                <CardFace
                  card={card}
                  width="100%"
                  density="micro"
                  onClick={() => setZoomCard(card)}
                />
                <span className="lobby-card-qty">×{count}</span>
              </div>
            ))}
          </div>
        </div>
      ))}
    </>
  );
}
