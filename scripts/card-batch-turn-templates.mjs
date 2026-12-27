// Complete, independently verifiable extensions of the existing turn/deck templates.
const qty = (n) => /^[1-9]\d?$/u.test(n) && Number(n) <= 60;
const after = (tag, damage, ...nodes) => ({ tag, fields: { damage, a5Effect: nodes } });
const flip = (n) => ({ kind: "random_branch", heads: [n], tails: [] });
const evolve = () => [
  { kind: "evolve_from_deck", target: "source", ignoreTiming: true },
  { kind: "shuffle_deck" },
];
const mill = (side, count = 1) => ({
  kind: "behavior",
  id: side === "自己" ? "resource.discard_top" : "rules.discard-opponent-top",
  params: { count },
});
function deck(t, d) {
  let m = /^将(自己|对手)牌库上方的([1-9]\d?)张卡牌放于弃牌区。$/u.exec(t);
  if (m && qty(m[2])) return after("mill_variant", d, mill(m[1], Number(m[2])));
  m = /^双方玩家[，,]各从牌库上方抽取([1-9]\d?)张卡牌。$/u.exec(t);
  if (m && qty(m[1]))
    return after("draw_both", d, { kind: "draw_cards", side: "both", count: Number(m[1]) });
  m = /^查看(自己|对手)牌库上方([1-9]\d?)张卡牌后[，,]以任意顺序重新排列[，,]放回牌库上方。$/u.exec(
    t,
  );
  if (m && qty(m[2]))
    return after("order_top", d, {
      kind: "look_top",
      count: Number(m[2]),
      side: m[1] === "对手" ? "opponent" : "self",
      reorder: true,
    });
  if (/^查看自己牌库上方1张卡牌后[，,]放回原处。若希望[，,]可以将那张卡牌放于弃牌区。$/u.test(t))
    return after("inspect_optional_mill", d, { kind: "behavior", id: "std.choose-discard-top" });
  if (
    /^查看自己牌库上方1张卡牌。将那张卡牌加入手牌。或者[，,]将那张卡牌放于弃牌区[，,]从自己牌库上方抽取1张卡牌。$/u.test(
      t,
    )
  )
    return after("take_or_redraw", d, { kind: "look_top", count: 1, discardAndDraw: true });
  return null;
}
function turns(t, d) {
  if (
    /^(?:从自己牌库中选择1张|选择自己牌库中1张)[，,]?从这只宝可梦进化而来的卡牌[，,]放于这只宝可梦身上进行进化。并重洗牌库。$/u.test(
      t,
    )
  )
    return after("evolve_source", d, ...evolve());
  if (
    /^这个招式[，,]即使是先攻玩家的最初回合也可以使用。选择自己牌库中1张[，,]从这只宝可梦进化而来的卡牌[，,]放于这只宝可梦身上进行进化。并重洗牌库。$/u.test(
      t,
    )
  )
    return {
      tag: "opening_evolution",
      fields: { damage: d, requirements: { firstTurn: true }, a5Effect: evolve() },
    };
  if (/^在下一个对手的回合[，,]受到这个招式影响的宝可梦无法使用招式。$/u.test(t))
    return after("lock_without_comma", d, {
      kind: "modifier",
      side: "opponent",
      modifier: {
        kind: "cannot_attack",
        scope: "entity",
        duration: "until_end_of_opponent_next_turn",
        value: 1,
      },
    });
  if (
    /^抛掷1次硬币[，,]?如果为正面[，,]则选择对手的1只备战宝可梦[，,]将其与战斗宝可梦互换。$/u.test(
      t,
    )
  )
    return after(
      "coin_gust",
      d,
      flip({ kind: "switch_active", side: "opponent", target: "bench" }),
    );
  const m = /^抛掷1次硬币[，,]?如果为正面[，,]则回复这只宝可梦「([1-9]\d*0)」HP。$/u.exec(t);
  if (m && Number(m[1]) <= 990)
    return after("coin_heal", d, flip({ kind: "heal", target: "source", amount: Number(m[1]) }));
  return null;
}
export function turnAttackTemplate(t, raw) {
  if (typeof raw !== "string" || (raw !== "none" && !/^[1-9]\d*$/u.test(raw))) return null;
  const d = raw === "none" ? 0 : Number(raw);
  return Number.isSafeInteger(d) ? (deck(t, d) ?? turns(t, d)) : null;
}
