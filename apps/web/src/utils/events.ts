import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import type { SeatId } from "@open-poke-dojo/engine";

export type ProjectedLogSegment =
  { kind: "text"; text: string } | { kind: "card"; printId: number; name: string };

function interleaveCardSegments(
  prints: readonly number[],
  cardName: (printId: number) => string,
): ProjectedLogSegment[] {
  const segments: ProjectedLogSegment[] = [];
  prints.forEach((printId, idx) => {
    if (idx > 0) segments.push({ kind: "text", text: "、" });
    segments.push({ kind: "card", printId, name: cardName(printId) });
  });
  return segments;
}

function formatCoinOutcome(flips: readonly boolean[]): string {
  if (flips.length === 1) return flips[0] ? "正面" : "反面";
  const heads = flips.filter(Boolean).length;
  const tails = flips.length - heads;
  const detail = flips.map((h) => (h ? "正" : "反")).join("、");
  return `${heads} 正 ${tails} 反（${detail}）`;
}

export function describeProjectedEventSegments(
  ev: BattleViewEnvelope["recentEvents"][number],
  seatLabel: (seat: SeatId) => string,
  cardName: (printId: number) => string,
  attackName: (id: string) => string = (id) => id,
): ProjectedLogSegment[] {
  const actor = seatLabel(ev.seat);
  switch (ev.type) {
    case "coinFlipped": {
      const summary = formatCoinOutcome(ev.flips);
      if (ev.print !== undefined) {
        return [
          { kind: "text", text: `${actor} 投掷硬币（` },
          { kind: "card", printId: ev.print, name: cardName(ev.print) },
          { kind: "text", text: `）：${summary}` },
        ];
      }
      return [{ kind: "text", text: `${actor} 投掷硬币：${summary}` }];
    }
    case "attackCopied":
      return [
        { kind: "text", text: `${actor} 借用 ` },
        { kind: "card", printId: ev.print, name: cardName(ev.print) },
        { kind: "text", text: ` 的招式（${attackName(ev.attack)}）` },
      ];
    case "trainerUsed":
      return [
        { kind: "text", text: `${actor} 使用 ` },
        ...interleaveCardSegments(ev.prints, cardName),
      ];
    case "cardsDiscarded":
      return [
        { kind: "text", text: `${actor} 弃置 ` },
        ...interleaveCardSegments(ev.prints, cardName),
      ];
    case "cardsInspected":
      return [
        { kind: "text", text: `${actor} 查看对手手牌 ` },
        ...interleaveCardSegments(ev.prints, cardName),
      ];
    case "cardsRevealed":
      return [
        { kind: "text", text: `${actor} 展示 ` },
        ...interleaveCardSegments(ev.prints, cardName),
      ];
    case "cardsLost":
      return [
        { kind: "text", text: `${actor} 将 ` },
        ...interleaveCardSegments(ev.prints, cardName),
        { kind: "text", text: " 放逐至放逐区" },
      ];
    case "returned":
      return [
        { kind: "text", text: `${actor} 将 ` },
        { kind: "card", printId: ev.print, name: cardName(ev.print) },
        { kind: "text", text: " 收回" },
      ];
    default:
      return [
        {
          kind: "text",
          text: describeProjectedEvent(ev, seatLabel, cardName, attackName),
        },
      ];
  }
}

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
    case "attackCopied":
      return `${actor} 借用 ${cardName(ev.print)} 的招式（${attackName(ev.attack)}）`;
    case "coinFlipped": {
      const summary = formatCoinOutcome(ev.flips);
      return ev.print !== undefined
        ? `${actor} 投掷硬币（${cardName(ev.print)}）：${summary}`
        : `${actor} 投掷硬币：${summary}`;
    }
    case "damage":
      return `${actor}的${ev.target === "bench" ? `备战位 ${ev.bench + 1}` : "战斗宝可梦"}受到 ${ev.D6} 点伤害`;
    case "trainerUsed":
      return `${actor} 使用 ${ev.prints.map(cardName).join("、")}`;
    case "cardsDiscarded":
      return `${actor} 弃置 ${ev.prints.map(cardName).join("、")}`;
    case "cardsInspected":
      return `${actor} 查看对手手牌 ${ev.prints.map(cardName).join("、")}`;
    case "cardsRevealed":
      return `${actor} 展示 ${ev.prints.map(cardName).join("、")}`;
    case "cardsLost":
      return `${actor} 将 ${ev.prints.map(cardName).join("、")} 放逐至放逐区`;
    case "returned":
      return `${actor} 将 ${cardName(ev.print)} 收回`;
    case "handDeckTopSwapped":
      return `${actor} 互换一张手牌和牌库顶`;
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
