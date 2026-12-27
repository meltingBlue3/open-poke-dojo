const flat = (raw) =>
  raw === "none" || (/^[1-9]\d*$/u.test(raw) && Number.isSafeInteger(Number(raw)));
const after = (tag, damage, ...a5Effect) => ({ tag, fields: { damage, a5Effect } });

export function parentAttackTemplate(t, raw, abilityName) {
  if (flat(raw)) {
    const damage = raw === "none" ? 0 : Number(raw);
    const own = /^在下一个自己的回合[，,]这只宝可梦无法使用「([^「」。]+)」。$/u.exec(t);
    if (own && own[1] === abilityName && damage > 0)
      return after("lock_own_executed_slot", damage, {
        kind: "behavior",
        id: "std.lock-executed-slot-next-turn",
      });

    if (
      /^抛掷1次硬币[，,]?如果为正面[，,]则选择自己牌库中最多2张「基本【水】能量」[，,]附着于这只宝可梦身上。并重洗牌库。$/u.test(
        t,
      )
    )
      return after("coin_attach_self_water", damage, {
        kind: "random_branch",
        heads: [
          { kind: "attach_deck_energy", max: 2, attribute: 3, toSource: true },
          { kind: "shuffle_deck" },
        ],
        tails: [],
      });

    if (/^选择自己牌库中的1张竞技场[，,]在给对手看过之后[，,]?加入手牌。并重洗牌库。$/u.test(t))
      return after(
        "stadium_search",
        damage,
        {
          kind: "search_deck",
          max: 1,
          filter: "trainer",
          predicate: { kind: "subtype", value: "stadium" },
          reveal: true,
        },
        { kind: "shuffle_deck" },
      );
  }

  if (
    /^抛掷2次硬币[，,]如果全为正面的话[，,]则追加造成20伤害。$/u.test(t) &&
    /^[1-9]\d*\+$/u.test(raw) &&
    Number.isSafeInteger(parseInt(raw, 10))
  )
    return {
      tag: "two_heads_bonus",
      fields: {
        damage: parseInt(raw, 10),
        preDamageEffect: [
          { kind: "coins", count: 2 },
          { kind: "behavior", id: "std.two-heads-bonus-count" },
        ],
        preDamageCount: { step: 1, per: 20 },
      },
    };
  return null;
}
