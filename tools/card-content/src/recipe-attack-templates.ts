import type { EffectNode } from "@open-poke-dojo/engine";

const conditions = { 中毒: "poison", 灼伤: "burn", 混乱: "confusion", 睡眠: "sleep" } as const;
type Condition = (typeof conditions)[keyof typeof conditions];
export type AttackTemplate =
  | { id: "L07"; revision: 1; condition: Condition }
  | { id: "L14"; revision: 1; count: number }
  | { id: "L21"; revision: 1; side: "self" | "opponent"; count: number };

// Match the entire observed Chinese clause, not a normalized substring. Even a
// trailing newline is not accepted. No substitution of a representative member.
export function parseTemplate(direct: string, text: string): AttackTemplate | undefined {
  if (direct === "L07") {
    const result = /^(?:令|使)对手的战斗宝可梦陷入【(中毒|灼伤|混乱|睡眠)】状态。(?![\s\S])/u.exec(
      text,
    );
    if (result)
      return {
        id: "L07",
        revision: 1,
        condition: conditions[result[1] as keyof typeof conditions],
      };
  }
  if (direct === "L14") {
    const result = /^从自己(?:的)?牌库上方抽取([1-4])张卡牌。?(?![\s\S])/u.exec(text);
    if (result) return { id: "L14", revision: 1, count: Number(result[1]) };
  }
  if (direct === "L21") {
    const result = /^将(自己|对手)牌库上方(?:的)?([1-5])张卡牌放于弃牌区。(?![\s\S])/u.exec(text);
    if (result)
      return {
        id: "L21",
        revision: 1,
        side: result[1] === "自己" ? "self" : "opponent",
        count: Number(result[2]),
      };
  }
  return;
}

export function expandAttackTemplate(template: AttackTemplate): EffectNode {
  switch (template.id) {
    case "L07":
      return { kind: "condition", side: "opponent", spec: { kind: template.condition } };
    case "L14":
      return { kind: "draw_cards", side: "self", count: template.count };
    case "L21":
      return { kind: "discard_top", side: template.side, count: template.count };
  }
}
