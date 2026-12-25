import { CardFace } from "@open-poke-dojo/ui";
import { formatLabel } from "../../utils/deckHelpers";
import type { DeckDetailModel } from "./useLobbyState";

export function DeckCardBreakdown({ model }: { model: DeckDetailModel }) {
  const { setZoomCard, format, inspectedDeck, inspectedBreakdown } = model;
  return (
    <>
      {inspectedDeck.format === format ? (
        <>
          <div>
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: 12,
                fontWeight: 700,
                color: "var(--ink2)",
                marginBottom: 6,
              }}
            >
              <span>宝可梦 {inspectedBreakdown.pokemon}</span>
              <span>训练家 {inspectedBreakdown.trainer}</span>
              <span>能量 {inspectedBreakdown.energy}</span>
            </div>
            <div
              style={{
                display: "flex",
                height: 7,
                borderRadius: 999,
                overflow: "hidden",
                backgroundColor: "var(--line)",
              }}
            >
              <div
                style={{
                  width: `${(inspectedBreakdown.pokemon / 60) * 100}%`,
                  backgroundColor: "#e04f33",
                }}
              />
              <div
                style={{
                  width: `${(inspectedBreakdown.trainer / 60) * 100}%`,
                  backgroundColor: "#2f80ed",
                }}
              />
              <div
                style={{
                  width: `${(inspectedBreakdown.energy / 60) * 100}%`,
                  backgroundColor: "#2ecc9a",
                }}
              />
            </div>
          </div>

          {(
            [
              { title: "宝可梦", list: inspectedBreakdown.pokemonEntries },
              { title: "训练家", list: inspectedBreakdown.trainerEntries },
              { title: "能量", list: inspectedBreakdown.energyEntries },
            ] as const
          ).map((group) => (
            <div key={group.title}>
              <div style={{ fontSize: 12, fontWeight: 800, color: "var(--ink2)", marginBottom: 8 }}>
                {group.title} ({group.list.reduce((s, e) => s + e.count, 0)})
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(4, 1fr)", gap: 8 }}>
                {group.list.map(({ card, count }) => (
                  <div key={card.printId} style={{ position: "relative" }}>
                    <CardFace
                      card={card}
                      width="100%"
                      density="micro"
                      onClick={() => setZoomCard(card)}
                    />
                    <span
                      style={{
                        position: "absolute",
                        right: 3,
                        bottom: 3,
                        backgroundColor: "rgba(27,42,74,0.88)",
                        color: "#ffffff",
                        fontSize: 10,
                        fontWeight: 800,
                        padding: "1px 5px",
                        borderRadius: 6,
                      }}
                    >
                      ×{count}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </>
      ) : (
        <p style={{ color: "var(--ink2)", fontSize: 12 }}>
          切换至{formatLabel(inspectedDeck.format)}以查看对应的生效卡牌。
        </p>
      )}
    </>
  );
}
