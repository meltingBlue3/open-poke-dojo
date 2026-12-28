import { EnergyIcon } from "./EnergyIcon.js";
import type { CardPresentation } from "./cardFaceTypes.js";

function PokemonAbilitiesAndAttacks({
  card,
  isFull,
  isRuleBox,
}: {
  card: CardPresentation;
  isFull: boolean;
  isRuleBox: boolean;
}) {
  const boxBg = isRuleBox ? "rgba(255,255,255,0.08)" : "rgba(255,255,255,0.72)";

  return (
    <>
      {card.abilitiesSummary.slice(0, 1).map((ab) => (
        <div
          key={ab.id}
          style={{
            backgroundColor: boxBg,
            borderRadius: 5,
            padding: isFull ? "4px 6px" : "2px 4px",
          }}
        >
          <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
            <span
              style={{
                fontSize: isFull ? 9.5 : 7,
                fontWeight: 800,
                backgroundColor: "#e04f33",
                color: "#ffffff",
                padding: "0 4px",
                borderRadius: 3,
              }}
            >
              特性
            </span>
            <span
              style={{
                fontSize: isFull ? 11.5 : 8.5,
                fontWeight: 700,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {ab.name}
            </span>
          </div>
          {isFull && (
            <div style={{ fontSize: 10.5, opacity: 0.85, marginTop: 2, lineHeight: 1.3 }}>
              {ab.text}
            </div>
          )}
        </div>
      ))}
      {card.attacksSummary.slice(0, isFull ? 2 : 1).map((atk) => (
        <div
          key={atk.id}
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 2,
            backgroundColor: boxBg,
            borderRadius: 5,
            padding: isFull ? "5px 7px" : "2px 4px",
          }}
        >
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 4,
            }}
          >
            <div style={{ display: "flex", alignItems: "center", gap: 2, minWidth: 0 }}>
              {(isFull ? atk.cost : atk.cost.slice(0, 3)).map((code, idx) => (
                <EnergyIcon key={`${atk.id}-${idx}`} code={code} size={isFull ? 14 : 9.5} />
              ))}
              <span
                style={{
                  fontSize: isFull ? 12 : 8.5,
                  fontWeight: 700,
                  marginLeft: 2,
                  whiteSpace: "nowrap",
                  overflow: "hidden",
                  textOverflow: "ellipsis",
                }}
              >
                {atk.name}
              </span>
            </div>
            {atk.damage > 0 && (
              <span style={{ fontSize: isFull ? 13 : 9, fontWeight: 800, flexShrink: 0 }}>
                {atk.damage}
              </span>
            )}
          </div>
          {isFull && atk.text && atk.text !== atk.name && (
            <div style={{ fontSize: 10.5, opacity: 0.82, lineHeight: 1.3 }}>{atk.text}</div>
          )}
        </div>
      ))}
    </>
  );
}

export function CardFallbackDetails({
  card,
  isFull,
  isRuleBox,
}: {
  card: CardPresentation;
  isFull: boolean;
  isRuleBox: boolean;
}) {
  return (
    <div
      style={{
        flex: "1 1 auto",
        padding: isFull ? "4px 10px 8px" : "2px 6px 5px",
        display: "flex",
        flexDirection: "column",
        gap: isFull ? 6 : 3,
        minHeight: 0,
        overflow: "hidden",
      }}
    >
      {card.category === "trainer" ? (
        <p
          style={{
            margin: 0,
            fontSize: isFull ? 12.5 : 8.5,
            lineHeight: 1.38,
            color: "#2b3b5a",
            display: "-webkit-box",
            WebkitLineClamp: isFull ? 6 : 3,
            WebkitBoxOrient: "vertical",
            overflow: "hidden",
          }}
        >
          {card.trainerText ?? card.name}
        </p>
      ) : (
        <PokemonAbilitiesAndAttacks card={card} isFull={isFull} isRuleBox={isRuleBox} />
      )}
      {isFull && (
        <div
          style={{
            marginTop: "auto",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            fontSize: 10,
            opacity: 0.72,
            borderTop: "1px solid rgba(148,163,184,0.28)",
            paddingTop: 4,
          }}
        >
          <span>
            {card.setCode} #{card.collectorNumber}
          </span>
          {card.retreat !== undefined && <span>撤退 {card.retreat}</span>}
        </div>
      )}
    </div>
  );
}
