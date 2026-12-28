import { matchPassiveTemplate } from "./card-batch-passive-templates.mjs";
import { standardAttackTemplate } from "./card-batch-standard.mjs";
import { targetedDamage, clean, cost, rule } from "./card-batch-facts.mjs";
const searches = {
  基本能量: "basic_energy",
  能量: "energy",
  宝可梦: "pokemon",
  支援者: "supporter",
  物品: "item",
};
const cond = { 睡眠: "sleep", 灼伤: "burn", 麻痹: "paralysis", 混乱: "confusion", 中毒: "poison" };
// Only complete, anchored templates can emit executable effects. No substring synthesis.
export function attackTemplate(a) {
  const text = clean(a.abilityText),
    raw = a.abilityDamage;
  const flat = /^\d+$/u.test(raw),
    d = flat ? Number(raw) : 0;
  if (!a.abilityName || a.abilityName === "none" || !cost(a.abilityCost)) return null;
  if (text === "none" && flat) return { tag: "fixed_damage", fields: { damage: d } };
  let m = /^抛掷(\d+)次硬币[，,]造成正面次数[×x](\d+)(?:点)?伤害。$/u.exec(text);
  if (m && raw === m[2] + "×" && Number(m[1]) > 0)
    return {
      tag: "coin_count_per",
      fields: { damage: 0, coin: { count: Number(m[1]), per: Number(m[2]) } },
    };
  m = /^给这只宝可梦也造成(\d+)(?:点)?伤害。$/u.exec(text);
  if (m && flat) return { tag: "recoil", fields: { damage: d, recoil: { user: Number(m[1]) } } };
  m = /^(?:使|令)?对手的战斗宝可梦陷入【(睡眠|灼伤|麻痹|混乱|中毒)】状态。$/u.exec(text);
  if (m && (flat || raw === "none"))
    return {
      tag: "condition",
      fields: {
        damage: d,
        a5Effect: [{ kind: "condition", side: "opponent", spec: { kind: cond[m[1]] } }],
      },
    };
  const target = targetedDamage(a);
  if (target) return target;
  m =
    /^选择自己牌库中(?:最多|的)?([1-9]\d?)张(基本能量|宝可梦|支援者|能量|物品)，在给对手看过之后，?加入手牌。并重洗牌库。$/u.exec(
      text,
    );
  if (m && (flat || raw === "none") && Number(m[1]) <= 60)
    return {
      tag: "search",
      fields: {
        damage: d,
        a5Effect: [
          { kind: "search_deck", filter: searches[m[2]], max: Number(m[1]), reveal: true },
          { kind: "shuffle_deck" },
        ],
      },
    };
  m = /^从自己(?:的)?牌库上方抽取(\d+)张卡牌。$/u.exec(text);
  if (m && (flat || raw === "none"))
    return {
      tag: "draw",
      fields: { damage: d, a5Effect: [{ kind: "draw_cards", side: "self", count: Number(m[1]) }] },
    };
  return standardAttackTemplate(text, raw, a.abilityName);
}
export function abilityTemplate(a) {
  const t = clean(a.featureDesc);
  if (!a.featureName || a.featureName === "none") return null;
  const reduction = /^这只宝可梦所受到的招式的伤害「-([1-9]\d*0)」。$/u.exec(t);
  if (reduction)
    return {
      tag: "damage_reduction",
      fields: {
        staticModifiers: [{ kind: "damage_in", scope: "self", delta: -Number(reduction[1]) }],
      },
    };
  if (
    t ===
    "当这只宝可梦，在战斗场上受到对手宝可梦的招式的伤害时，将3个伤害指示物放置于使用了招式的宝可梦身上。"
  )
    return { tag: "retaliate_three", fields: { script: "std.retaliate-three" } };
  return matchPassiveTemplate(t);
}
const gaps = [
  ["ko_energy_transfer", /昏厥.{0,160}(?:能量.{0,45}附着|附着.{0,45}能量)/u],
  ["last_turn_attack", /(?:上[个一]?回合|上一个回合).{0,35}(?:使用|使出).{0,30}招式/u],
  ["stadium_hand_attachment", /从手牌.{0,25}(?:附着|能量).{0,25}(?:能量|附着)/u],
  ["energy_leaves_with_host", /附着.{0,45}能量.{0,45}(?:返回|放回|回到).{0,8}手牌/u],
];
const trainerTemplates = [
  ["draw", /^从自己(?:的)?牌库上方抽取\d+张卡牌。$/u],
  [
    "shuffle_draw",
    /^(?:双方玩家|自己|对手).{0,16}手牌.{0,10}放回牌库重洗。然后，.{0,25}抽取\d+张卡牌。$/u,
  ],
  [
    "search",
    /^选择自己牌库中(?:最多)?\d+张[^。]{1,28}，在给对手看过之后，加入手牌。并重洗牌库。$/u,
  ],
  ["recover", /^选择自己弃牌区中(?:最多)?\d+张[^。]{1,28}，(?:在给对手看过之后，)?加入手牌。$/u],
  ["heal", /^(?:将|把)自己(?:的)?(?:1只|战斗)宝可梦的HP恢复[「“]?\d+[」”]?。$/u],
  ["coin_switch", /^抛掷1次硬币，如果为正面，.{0,32}战斗宝可梦.{0,18}备战宝可梦互换。$/u],
  ["coin_search", /^抛掷1次硬币，如果为正面，选择自己牌库中1张.{0,26}加入手牌。并重洗牌库。$/u],
  ["tool_damage", /^附着有这张卡的宝可梦.{0,24}(?:招式的伤害|受到的伤害).{0,8}[+-]\d+[」”]?。$/u],
];
export const buckets = [
  "vanilla_pokemon",
  "simple_dsl_pokemon",
  "dsl_trainers",
  "script_cards",
  "likely_engine_gap",
].map((x) => "bucket_" + x);
export function classify(r) {
  // Pokémon rule boxes describe prizes, not the trigger of an adjacent attack or ability.
  const slots = [
    ...r.attacks.map((x) => clean(x.abilityText)),
    ...r.features.map((x) => clean(x.featureDesc)),
  ];
  if (r.category === "trainer" || (r.category === "energy" && r.d.energyType === "2"))
    slots.push(...(r.trainer?.body ?? rule(r.d.ruleText)).split("|"));
  const flags = gaps
    .filter(
      ([id, re]) =>
        (id !== "stadium_hand_attachment" || r.d.trainerTypeText === "竞技场") &&
        slots.some((text) => re.test(text)),
    )
    .map((x) => x[0]);
  if (flags.length) return [buckets[4], flags];
  if (
    r.valid &&
    r.category === "pokemon" &&
    (r.d.featureFlag === "1") === !!r.features.length &&
    r.features.every(abilityTemplate) &&
    !r.d.skills?.length &&
    !r.d.ruleText &&
    r.attacks.length
  ) {
    const ts = [...r.attacks.map(attackTemplate), ...r.features.map(abilityTemplate)];
    if (ts.every(Boolean))
      return [buckets[ts.every((x) => x.tag === "fixed_damage") ? 0 : 1], ts.map((x) => x.tag)];
  }
  if (r.valid && r.category === "trainer") {
    const hit = trainerTemplates.find(([, re]) => re.test(r.trainer?.body ?? rule(r.d.ruleText)));
    if (hit) return [buckets[2], [hit[0]]];
  }
  return [buckets[3], [r.valid ? "manual_rule_review" : "incomplete_identity"]];
}
