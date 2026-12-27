// Entire printed clause and damage field must both match.
const positive = (x) => /^[1-9]\d?$/u.test(x) && Number(x) <= 60;
const hit = (tag, damage, fields) => ({ tag, fields: { damage, ...fields } });
const after = (tag, damage, ...nodes) => hit(tag, damage, { a5Effect: nodes });
const behavior = (id, params) =>
  params ? { kind: "behavior", id, params } : { kind: "behavior", id };

function countDamage(t, raw) {
  const m =
    /^造成(自己弃牌区中，拥有招式「团结之翼」的宝可梦的张数|自己场上的拥有招式「轮唱」的宝可梦数量)×([1-9]\d*)伤害。$/u.exec(
      t,
    );
  if (!m || raw !== m[2] + "×" || Number(m[2]) % 10 || !Number.isSafeInteger(Number(m[2])))
    return null;
  const discard = m[1].startsWith("自己弃牌区");
  const predicate = { kind: "hasAttackName", value: discard ? "团结之翼" : "轮唱" };
  const expr = discard
    ? { kind: "zone_cards", side: "self", zone: "discard", predicate }
    : { kind: "board_count", side: "self", zone: "board", predicate };
  return hit("attack_name_count", 0, { damageExpr: { kind: "mul", factor: Number(m[2]), expr } });
}

function transfer(t, d) {
  const selected =
    /^选择这只宝可梦身上附着的([1-9]\d?)个(基本)?能量[，,]转附于(?:1只)?备战宝可梦身上。$/u.exec(t);
  if (selected && selected[1] === "1")
    return after(
      "source_transfer",
      d,
      behavior("std.transfer-source-energy", {
        count: Number(selected[1]),
        ...(selected[2] ? { basicOnly: true } : {}),
      }),
    );
  const all =
    /^将这只宝可梦身上附着的所有能量[，,](转附于1只|以任意方式转附于)备战宝可梦身上。$/u.exec(t);
  if (all)
    return after(
      "source_transfer_all",
      d,
      behavior("std.transfer-source-energy", {
        count: "all",
        ...(all[1].startsWith("以") ? { spread: true } : {}),
      }),
    );
  return null;
}

function hand(t, d) {
  if (/^在不看对手手牌正面的前提下[，,]选择其中1张[，,]?放于弃牌区。$/u.test(t))
    return after("blind_discard", d, behavior("std.blind-discard-hand"));
  const discard = /^对手选择对手自己的([1-9]\d?)张手牌[，,]放于弃牌区。$/u.exec(t);
  if (discard && positive(discard[1]))
    return after("rival_self_discard", d, {
      kind: "move_hand",
      destination: "discard",
      side: "opponent",
      count: Number(discard[1]),
    });
  const refill =
    /^(若希望[，,]可以?)?从(?:自己(?:的)?)?牌库上方抽取卡牌[，,]直到自己的手牌变为([1-9]\d?)张为止。$/u.exec(
      t,
    );
  if (refill && positive(refill[2])) {
    const draw = { kind: "draw_cards", side: "self", count: { untilHand: Number(refill[2]) } };
    return after("refill_hand", d, refill[1] ? { kind: "optional", nodes: [draw] } : draw);
  }
  const reset = /^将自己的手牌全部放于弃牌区[，,]从牌库上方抽取([1-9]\d?)张卡牌。$/u.exec(t);
  if (reset && positive(reset[1]))
    return after(
      "discard_redraw",
      d,
      { kind: "move_hand", destination: "discard", count: "all" },
      { kind: "draw_cards", side: "self", count: Number(reset[1]) },
    );
  return null;
}

function recoverOrAttach(t, d) {
  const recover =
    /^选择自己弃牌区中(最多|的)([1-9]\d?)张(宝可梦|基本能量|物品|支援者|训练家)[，,]在给对手看过之后[，,]?加入手牌。$/u.exec(
      t,
    );
  if (recover && positive(recover[2]) && (recover[1] === "最多" || recover[2] === "1")) {
    const filters = {
      宝可梦: "pokemon",
      基本能量: "basic_energy",
      物品: "item",
      支援者: "supporter",
      训练家: "trainer",
    };
    return after("discard_recover", d, {
      kind: "recover_discard",
      destination: "hand",
      max: Number(recover[2]),
      filters: [filters[recover[3]]],
    });
  }
  const attach =
    /^选择自己牌库中(最多|的)?([1-9]\d?)张(基本能量|「基本【(草|火|水|雷|超|斗|恶|钢|妖)】能量」)[，,](以任意方式附着于自己的宝可梦|附着于自己的1只宝可梦|附着于这只宝可梦|附着于自己的宝可梦|以任意方式附着于备战宝可梦|附着于自己的1只备战宝可梦|附着于自己的1只【基础】宝可梦|以任意方式附着于自己的「未来」宝可梦)身上。并重洗牌库。$/u.exec(
      t,
    );
  if (attach && positive(attach[2]) && (attach[1] === "最多" || attach[2] === "1")) {
    const host = attach[5];
    const attrs = { 草: 1, 火: 2, 水: 3, 雷: 4, 超: 5, 斗: 6, 恶: 7, 钢: 8, 妖: 9 };
    const node = {
      kind: "attach_deck_energy",
      max: Number(attach[2]),
      ...(attach[4] ? { attribute: attrs[attach[4]] } : {}),
      ...(host.includes("这只") ? { toSource: true } : {}),
      ...(host.includes("备战") ? { hostZone: "bench" } : {}),
      ...(host.includes("1只") ? { sameHost: true } : {}),
      ...(host.includes("【基础】") ? { hostPredicate: { kind: "stage", value: "basic" } } : {}),
      ...(host.includes("「未来」") ? { hostTrait: "future" } : {}),
    };
    return after("deck_basic_attach", d, node, { kind: "shuffle_deck" });
  }
  const fromDiscard =
    /^选择自己弃牌区中(最多|的)([1-9]\d?)张(基本能量|能量|「基本【(草|火|水|雷|超|斗|恶|钢|妖)】能量」)[，,](附着于这只宝可梦|附着于备战宝可梦|以任意方式附着于自己的宝可梦|附着于自己的1只宝可梦|附着于1只备战宝可梦|以任意方式附着于备战宝可梦|附着于自己的【龙】宝可梦)身上。$/u.exec(
      t,
    );
  if (
    fromDiscard &&
    positive(fromDiscard[2]) &&
    (fromDiscard[1] === "最多" || fromDiscard[2] === "1")
  ) {
    const host = fromDiscard[5],
      max = Number(fromDiscard[2]);
    const attrs = { 草: 1, 火: 2, 水: 3, 雷: 4, 超: 5, 斗: 6, 恶: 7, 钢: 8, 妖: 9 };
    if (host === "附着于1只备战宝可梦" && max > 1) {
      if (max === 2 && fromDiscard[3] === "基本能量")
        return after("discard_attach_same_bench", d, behavior("std.attach-discard-two-one-bench"));
      return null;
    }
    const sameHost = host.includes("自己的1只");
    if (sameHost && max > 1 && !fromDiscard[4]) return null;
    if (host === "附着于备战宝可梦" && max > 1) return null;
    return after("discard_attach", d, {
      kind: "attach_effect_energy",
      zone: "discard",
      max,
      min: 1,
      target: host.includes("这只") ? "source" : host.includes("备战") ? "bench" : "board",
      ...(fromDiscard[4] ? { attribute: attrs[fromDiscard[4]] } : {}),
      ...(fromDiscard[3] === "能量" ? { anyEnergy: true } : {}),
      ...(sameHost && max > 1 ? { sameHost: true } : {}),
      ...(host.includes("【龙】") ? { hostAttribute: 10 } : {}),
    });
  }
  return null;
}
export function zoneAttackTemplate(t, raw) {
  if (typeof raw !== "string") return null;
  if (/^[1-9]\d*×$/u.test(raw)) return countDamage(t, raw);
  if (raw !== "none" && !/^[1-9]\d*$/u.test(raw)) return null;
  const d = raw === "none" ? 0 : Number(raw);
  if (!Number.isSafeInteger(d)) return null;
  if (d > 0 && /^在造成伤害前[，,]将放于对手战斗宝可梦身上的「宝可梦道具」放于弃牌区。$/u.test(t))
    return hit("strip_before_damage", d, {
      preDamageEffect: [
        {
          kind: "remove_field_card",
          scope: "opponent_active",
          all: true,
          targets: ["pokemon_tool"],
          destination: "discard",
        },
      ],
    });
  if (
    /^选择对手战斗宝可梦所拥有的1个招式。在下一个对手的回合[，,]受到这个招式影响的宝可梦[，,]?将无法使用被选择的招式。$/u.test(
      t,
    )
  )
    return after("lock_chosen_attack", d, behavior("lock.attack"));
  return transfer(t, d) ?? hand(t, d) ?? recoverOrAttach(t, d);
}
