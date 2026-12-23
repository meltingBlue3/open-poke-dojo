import { EnergyIcon, getAttributeMeta, type CardPresentation } from "@open-poke-dojo/ui";

const TRAINER_TYPES: Record<string, string> = {
  item: "物品",
  supporter: "支援者",
  pokemon_tool: "道具",
  stadium: "竞技场",
};
const STAGES: Record<string, string> = {
  basic: "基础",
  stage1: "1阶",
  stage2: "2阶",
  vstar: "VSTAR",
  vmax: "VMAX",
  restored: "复原",
  vunion: "V-UNION",
};

function kind(card: CardPresentation) {
  if (card.category === "trainer") return TRAINER_TYPES[card.subtype ?? ""] ?? "训练家";
  if (card.category === "energy") return card.basic ? "基本能量" : "特殊能量";
  return STAGES[card.stage ?? ""] ?? "宝可梦";
}

/**
 * Physical print artwork may predate the format's effective rules. Always show the
 * supplied face, including for replay and observer-scoped battle inspections.
 * Do not look up another face from the active catalog.
 */
export function EffectiveCardRules({ cards }: { cards: readonly CardPresentation[] }) {
  const unique = [...new Map(cards.map((card) => [card.printId, card])).values()];
  if (!unique.length) return null;
  return (
    <section
      className="opd-effective-rules"
      aria-label="生效规则"
      data-testid="effective-card-rules"
      tabIndex={0}
    >
      <header>
        <strong>生效规则</strong>
        <small>卡图仅供辨认；以此赛制卡牌资料为准</small>
      </header>
      {unique.map((card) => (
        <article
          key={card.printId}
          className="opd-effective-card"
          data-effective-print={card.printId}
        >
          <b>{card.name}</b>
          <div className="opd-effective-meta">
            {kind(card)}
            {card.attribute && <> · {getAttributeMeta(card.attribute).label}属性</>}
            {card.hp !== undefined && <> · HP {card.hp}</>}
            {card.retreat !== undefined && <> · 撤退 {card.retreat}</>}
          </div>
          {card.trainerText && <p>{card.trainerText}</p>}
          {card.energyText && <p>{card.energyText}</p>}
          {card.abilitiesSummary.map((ability) => (
            <p key={ability.id}>
              <b>特性 · {ability.name}</b>
              {ability.text && <span>{ability.text}</span>}
            </p>
          ))}
          {card.attacksSummary.map((attack) => (
            <p key={attack.id}>
              <b className="opd-effective-attack">
                {attack.name}
                {attack.cost.map((code, i) => (
                  <EnergyIcon key={i} code={code} size={13} />
                ))}
                {attack.damage > 0 && <span> · {attack.damage}</span>}
              </b>
              {attack.text && <span>{attack.text}</span>}
            </p>
          ))}
        </article>
      ))}
    </section>
  );
}
