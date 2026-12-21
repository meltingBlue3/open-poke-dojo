import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import type { SeatId } from "@open-poke-dojo/engine";

export function describeProjectedEvent(
  ev: BattleViewEnvelope["recentEvents"][number],
  seatLabel: (seat: SeatId) => string,
  cardName: (printId: number) => string,
  attackName: (id: string) => string = (id) => id,
): string {
  const actor = seatLabel(ev.seat);
  switch (ev.type) {
    case "attack":
      return `${actor} 宣告攻击（${attackName(ev.attack)}）`;
    case "damage":
      return `${actor}的${ev.target === "bench" ? `备战位 ${ev.bench + 1}` : "战斗宝可梦"}受到 ${ev.D6} 点伤害`;
    case "trainerUsed":
      return `${actor} 使用 ${ev.prints.map(cardName).join("、")}`;
    case "cardsDiscarded":
      return `${actor} 弃置 ${ev.prints.map(cardName).join("、")}`;
    case "cardsRevealed":
      return `${actor} 展示 ${ev.prints.map(cardName).join("、")}`;
    case "cardsLost":
      return `${actor} 将 ${ev.prints.map(cardName).join("、")} 放逐至放逐区`;
    case "returned":
      return `${actor} 将 ${cardName(ev.print)} 收回`;
    case "deckShuffled":
      return `${actor} 洗切牌库`;
    case "switched":
      return `${actor} 交替场上宝可梦`;
    case "trainerCheck":
      return `${actor} 训练家判定${ev.passed ? "通过" : "未通过"}`;
    case "effectBlocked":
      return `${actor} 效果被阻挡（${ev.count}）`;
    case "damageCountersMoved":
      return `向${actor}的宝可梦移动 ${ev.count} 个伤害指示物`;
    case "damageCountersPlaced":
      return `在${actor}的宝可梦身上放置 ${ev.count} 个伤害指示物`;
  }
}
