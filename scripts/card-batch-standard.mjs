import { parentAttackTemplate } from "./card-batch-parent-templates.mjs";
import { turnAttackTemplate } from "./card-batch-turn-templates.mjs";
import { matchDamageHealingTemplate } from "./card-batch-passive-templates.mjs";
import { boardAttackTemplate } from "./card-batch-board-templates.mjs";
import { matchDamageTemplate } from "./card-batch-damage-templates.mjs";
import { zoneAttackTemplate } from "./card-batch-zone-templates.mjs";
// A candidate is safe to scaffold only if one template accounts for the entire clause.
const positive = (s) => Number.isSafeInteger(Number(s)) && Number(s) > 0;
const gain = (s) => positive(s) && Number(s) % 10 === 0;
const amount = (s) => positive(s) && Number(s) <= 60;
const hit = (tag, damage, fields) => ({ tag, fields: { damage, ...fields } });
const after = (tag, damage, ...a5Effect) => hit(tag, damage, { a5Effect });
const detach = (target, count) => ({ kind: "discard_attached_energy", target, count });
const flip = (node) => ({ kind: "random_branch", heads: [node], tails: [] });
const status = {
  中毒: "poison",
  麻痹: "paralysis",
  灼伤: "burn",
  混乱: "confusion",
  睡眠: "sleep",
};
const condition = (name, side = "opponent") => ({
  kind: "condition",
  side,
  spec: { kind: status[name] },
});
const behavior = (id, params) =>
  params ? { kind: "behavior", id, params } : { kind: "behavior", id };
const next = (kind, side, value = 1, duration = "until_end_of_opponent_next_turn") => ({
  kind: "modifier",
  side,
  modifier: { kind, scope: "entity", duration, value },
});
const ownNext = "until_end_of_next_turn_of";
function coinTemplate(t, raw, damage) {
  const m = /^抛掷硬币直到出现反面，造成正面次数×(\d+)伤害。$/u.exec(t);
  if (m && gain(m[1]) && raw === m[1] + "×")
    return hit("coin_until_tails", 0, { coin: { count: "until_tails", per: Number(m[1]) } });
  const f = /^抛掷1次硬币，?如果为(正面|反面)，则(.+)。$/u.exec(t);
  if (!f) return null;
  if (f[1] === "反面")
    return f[2] === "这个招式失败" && /^\d+$/u.test(raw)
      ? hit("coin_failure", damage, { coin: "fail_on_tails" })
      : null;
  const more = /^追加造成(\d+)伤害$/u.exec(f[2]);
  if (more && gain(more[1]) && /^\d+\+$/u.test(raw))
    return hit("coin_bonus", damage, { coin: { count: 1, per: Number(more[1]) } });
  if (raw !== "none" && !/^\d+$/u.test(raw)) return null;
  const checked = onHeads(f[2]);
  return checked ? after(checked[0], damage, flip(checked[1])) : null;
}
function onHeads(t) {
  if (t === "选择对手战斗宝可梦身上附着的1个能量，转附于对手的备战宝可梦身上")
    return ["coin_transfer", behavior("std.transfer-opponent-active")];
  const status = /^令对手的战斗宝可梦陷入【(中毒|麻痹|灼伤|混乱|睡眠)】状态$/u.exec(t);
  if (status) return ["coin_status", condition(status[1])];
  if (t === "选择对手战斗宝可梦身上附着的1个能量，放于弃牌区")
    return ["coin_discard", detach("opponent_active", 1)];
  if (/^在下一个对手的回合，这只宝可梦不会?受到招式的伤害$/u.test(t))
    return ["coin_prevent_damage", next("prevent_attack_damage", "self")];
  if (/^在下一个对手的回合，这只宝可梦不会?受到招式的伤害和效果影响$/u.test(t))
    return ["coin_protect", behavior("std.protect-next-attack-turn")];
  return null;
}

const fixedEffects = new Map([
  ["在下一个自己的回合，这只宝可梦无法使用招式。", () => next("cannot_attack", "self", 1, ownNext)],
  [
    "在下一个对手的回合，受到这个招式影响的宝可梦，无法撤退。",
    () => next("cannot_retreat", "opponent"),
  ],
  [
    "在下一个对手的回合，受到这个招式影响的宝可梦，无法使用招式。",
    () => next("cannot_attack", "opponent"),
  ],
  [
    "将这只宝可梦与备战宝可梦互换。",
    () => ({ kind: "switch_active", side: "self", target: "active" }),
  ],
  [
    "将对手的战斗宝可梦与备战宝可梦互换。[放于战斗场的宝可梦由对手选择。]",
    () => ({ kind: "switch_active", side: "opponent", target: "active", chooser: "opponent" }),
  ],
  [
    "选择对手的1只备战宝可梦，将其与战斗宝可梦互换。",
    () => ({ kind: "switch_active", side: "opponent", target: "bench" }),
  ],
  ["选择对手战斗宝可梦身上附着的1个能量，放于弃牌区。", () => detach("opponent_active", 1)],
  ["将这只宝可梦身上附着的能量全部放于弃牌区。", () => detach("active", "all")],
  ["在下一个对手的回合，这只宝可梦不受到招式的伤害。", () => next("prevent_attack_damage", "self")],
]);
function support(t, d) {
  if (t === "查看对手的手牌。")
    return after("inspect_hand", d, behavior("std.inspect-opposing-hand"));
  if (t === "选择对手场上的宝可梦身上附着的1个能量，转附于对手的其他宝可梦身上。")
    return after("transfer_board", d, behavior("std.transfer-opponent-board"));
  if (/^若希望，可以?选择对手战斗宝可梦身上附着的1个能量，转附于对手的备战宝可梦身上。$/u.test(t))
    return after("transfer_active", d, {
      kind: "optional",
      nodes: [behavior("std.transfer-opponent-active")],
    });
  if (t === "选择自己牌库中最多2张【基础】宝可梦的「大吾的宝可梦」，放于备战区。并重洗牌库。")
    return after(
      "bench_named_basics",
      d,
      {
        kind: "search_deck",
        filter: "bench_basic",
        max: 2,
        predicate: { kind: "namePrefix", value: "大吾的" },
      },
      { kind: "shuffle_deck" },
    );
  return null;
}
function afterTemplate(t, d) {
  const build = fixedEffects.get(t);
  if (build) {
    const node = build();
    return after(node.modifier?.kind ?? node.kind, d, node);
  }
  let m = /^选择这只宝可梦身上附着的(\d+)个能量，放于弃牌区。$/u.exec(t);
  if (m && amount(m[1])) return after("discard_units", d, detach("active", Number(m[1])));
  m = /^回复这只宝可梦「(\d+)」HP。$/u.exec(t);
  if (m && gain(m[1]))
    return after("heal_user", d, { kind: "heal", target: "source", amount: Number(m[1]) });
  m = /^在下一个对手的回合，这只宝可梦所受到的招式的伤害「-(\d+)」。$/u.exec(t);
  if (m && gain(m[1])) return after("reduce_in", d, next("damage_in", "self", -Number(m[1])));
  m = /^在下一个对手的回合，受到这个招式影响的宝可梦所使用的招式的伤害「-(\d+)」。$/u.exec(t);
  if (m && gain(m[1])) return after("reduce_out", d, next("damage_out", "opponent", -Number(m[1])));
  m = /^令这只宝可梦陷入【(中毒|麻痹|灼伤|混乱|睡眠)】状态。$/u.exec(t);
  if (m) return after("self_condition", d, condition(m[1], "self"));
  return null;
}
function deckTemplate(t, d) {
  let m = /^将(自己|对手)牌库上方(\d+)张卡牌放于弃牌区。$/u.exec(t);
  if (m && amount(m[2]))
    return after(
      "mill",
      d,
      behavior(m[1] === "自己" ? "resource.discard_top" : "rules.discard-opponent-top", {
        count: Number(m[2]),
      }),
    );
  m = /^选择自己牌库中(?:的|最多)?(\d+)张【基础】宝可梦，放于备战区。并重洗牌库。$/u.exec(t);
  if (m && amount(m[1]))
    return after(
      "bench_basic",
      d,
      { kind: "search_deck", filter: "bench_basic", max: Number(m[1]) },
      { kind: "shuffle_deck" },
    );
  return null;
}
const hasTrait = (value) => ({ kind: "hasTrait", value });
function addedDamage(t, d) {
  const m =
    /^追加造成(对手战斗宝可梦身上放置的伤害指示物|这只宝可梦身上放置的伤害指示物|对手战斗宝可梦身上附着的能量|对手备战宝可梦|自己备战宝可梦)数量×(\d+)伤害。$/u.exec(
      t,
    );
  if (!m || !gain(m[2])) return null;
  const factor = Number(m[2]);
  if (m[1] === "对手战斗宝可梦身上放置的伤害指示物")
    return [10, 30, 40, 50].includes(factor)
      ? hit("defender_counters", d, { script: "std.defender-counters-" + factor })
      : null;
  const expr = {
    这只宝可梦身上放置的伤害指示物: { kind: "damage_counters", scope: "self" },
    对手战斗宝可梦身上附着的能量: { kind: "attached_energy_units", scope: "opponent_active" },
    对手备战宝可梦: { kind: "bench_count", scope: "opponent" },
    自己备战宝可梦: { kind: "bench_count", scope: "own" },
  }[m[1]];
  return hit("add_count", d, { damageExpr: { kind: "mul", factor, expr } });
}
function conditional(t, d) {
  if (t === "如果这只宝可梦身上附着了「火箭队能量」的话，则追加造成60伤害。")
    return hit("rocket_energy", d, { script: "std.rocket-energy-bonus" });
  const m = /^如果对手的战斗宝可梦是「宝可梦【ex】(・V)?」的话，则追加造成(\d+)伤害。$/u.exec(t);
  if (!m || !gain(m[2])) return null;
  const predicate = m[1]
    ? { kind: "any", predicates: ["ex", "V", "VSTAR", "VMAX", "V-UNION"].map(hasTrait) }
    : hasTrait("ex");
  return hit("defender_trait", d, {
    damageExpr: {
      kind: "if",
      cond: { kind: "opponent_active_matches", predicate },
      then: { kind: "const", value: Number(m[2]) },
    },
  });
}
function legacyAttackTemplate(t, raw) {
  if (typeof raw !== "string" || (raw !== "none" && !/^[1-9]\d*[+×]?$/u.test(raw))) return null;
  const d = parseInt(raw, 10) || 0;
  if (!Number.isSafeInteger(d)) return null;
  if (t.startsWith("抛掷")) return coinTemplate(t, raw, d);
  if (/^\d+\+$/u.test(raw)) return addedDamage(t, d) ?? conditional(t, d);
  if (raw !== "none" && !/^\d+$/u.test(raw)) return null;
  if (t === "这个招式的伤害不计算抗性。" && d > 0)
    return hit("ignore_resistance", d, { ignore: { resistance: true } });
  const m =
    /^给对手的([1-8])只备战宝可梦，也造成(\d+)伤害。\[备战宝可梦不计算弱点、抗性。\]$/u.exec(t);
  if (m && d > 0 && gain(m[2]))
    return hit("bench_extra", d, { targets: { benchDamage: Number(m[2]), count: Number(m[1]) } });
  return afterTemplate(t, d) ?? deckTemplate(t, d) ?? support(t, d);
}
export function standardAttackTemplate(t, raw, name) {
  return (
    legacyAttackTemplate(t, raw) ??
    zoneAttackTemplate(t, raw) ??
    matchDamageTemplate(t, raw) ??
    boardAttackTemplate(t, raw) ??
    matchDamageHealingTemplate(t, raw) ??
    turnAttackTemplate(t, raw) ??
    parentAttackTemplate(t, raw, name)
  );
}
