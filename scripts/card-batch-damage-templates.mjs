// Full printed damage clauses, paired with their damage-column shape.
const energy = Object.fromEntries(
  ["草", "火", "水", "雷", "超", "斗", "恶", "钢", "妖", "龙", "无色"].map((name, i) => [
    name,
    i + 1,
  ]),
);
const ten = (s) => /^[1-9]\d*0$/u.test(s) && Number(s) <= 10000;
const hit = (tag, damage, fields) => ({ tag, fields: { damage, ...fields } });
const mul = (factor, expr) => ({ kind: "mul", factor, expr });
const predicate = (kind, value) => ({ kind, value });
const boardCount = (zone, predicate) => ({ kind: "board_count", side: "self", zone, predicate });
const units = (scope, attribute) => ({
  kind: "attached_energy_units",
  scope,
  ...(attribute === undefined ? {} : { attribute }),
});
const counters = { kind: "damage_counters", scope: "self" };
const retreat = { kind: "effective_retreat", scope: "opponent_active" };
const byAttack = { kind: "lost_on_last_opponent_turn", byAttackDamage: true };
const evolution = {
  kind: "any",
  predicates: ["stage1", "stage2", "vstar", "vmax"].map((value) => predicate("stage", value)),
};
const damaged = predicate("hasDamageCounters", true);
function countClause(t) {
  const fixed = new Map([
    ["这只宝可梦身上附着的能量数量", units("self")],
    ["对手战斗宝可梦身上附着的能量数量", units("opponent_active")],
    ["对手所有宝可梦身上附着的能量数量", units("opponent_board")],
    ["这只宝可梦身上放置的伤害指示物数量", counters],
    ["对手战斗宝可梦【撤退】所需能量数量", retreat],
    ["自己备战宝可梦数量", { kind: "bench_count", scope: "own" }],
    ["对手备战宝可梦数量", { kind: "bench_count", scope: "opponent" }],
    ["双方备战宝可梦数量", { kind: "bench_count", scope: "both" }],
    ["自己场上的宝可梦数量", boardCount("board", predicate("category", "pokemon"))],
    ["自己场上【基础】宝可梦数量", boardCount("board", predicate("basic", true))],
    ["自己场上【1阶进化】宝可梦数量", boardCount("board", predicate("stage", "stage1"))],
    ["自己场上的进化宝可梦数量", boardCount("board", evolution)],
    ["自己场上身上放置有伤害指示物的宝可梦数量", boardCount("board", damaged)],
    ["对手已经获得的奖赏卡张数", { kind: "taken_prizes", scope: "opponent" }],
    ["自己手牌张数", { kind: "zone_cards", side: "self", zone: "hand" }],
    ["对手手牌张数", { kind: "zone_cards", side: "opponent", zone: "hand" }],
  ]);
  const match =
    /^(这只宝可梦|对手所有宝可梦)身上附着的【(草|火|水|雷|超|斗|恶|钢|妖|龙)】能量数量$/u.exec(t);
  return match
    ? units(match[1] === "这只宝可梦" ? "self" : "opponent_board", energy[match[2]])
    : fixed.get(t);
}
function counts(t, raw, d) {
  let m = /^(追加造成|造成)([^。]+)×(\d+)伤害。$/u.exec(t);
  if (m && ten(m[3]) && (m[1] === "追加造成" ? raw.endsWith("+") : raw === m[3] + "×")) {
    const base = m[1] === "追加造成" ? d : 0;
    const expr = countClause(m[2]);
    if (expr) return hit("damage_count", base, { damageExpr: mul(Number(m[3]), expr) });
    if (m[2] === "自己所有宝可梦身上放有的「宝可梦道具」数量" && m[3] === "30" && base === 0)
      return hit("damage_tool_count", 0, { script: "std.own-tools-per-30" });
    if (
      m[2] === "对手战斗宝可梦身上放置的伤害指示物数量" &&
      ["10", "20", "30", "40", "50"].includes(m[3])
    )
      return hit("damage_defender_count", base, { script: "std.defender-counters-" + m[3] });
  }
  m =
    /^这个招式的伤害，会被减少相当于(这只宝可梦身上放置的伤害指示物数量|对手战斗宝可梦【撤退】所需能量数量)×(\d+)的数值。$/u.exec(
      t,
    );
  return m && raw.endsWith("-") && ten(m[2])
    ? hit("damage_subtract", d, { damageExpr: mul(-Number(m[2]), countClause(m[1])) })
    : null;
}
const checkBoard = (side, zone, predicate) => ({ kind: "board_matches", side, zone, predicate });
function conditionClause(t) {
  const map = new Map([
    ["对手的战斗宝可梦为进化宝可梦", { kind: "opponent_active_matches", predicate: evolution }],
    [
      "对手的战斗宝可梦为【1阶进化】宝可梦",
      { kind: "opponent_active_matches", predicate: predicate("stage", "stage1") },
    ],
    [
      "对手的战斗宝可梦身上放置有伤害指示物",
      { kind: "opponent_active_matches", predicate: damaged },
    ],
    ["这只宝可梦身上放置有伤害指示物", { kind: "gte", expr: counters, min: 1 }],
    ["自己的备战宝可梦身上放置有伤害指示物", checkBoard("self", "bench", damaged)],
    ["场上有自己的竞技场", { kind: "own_stadium" }],
    ["自己的宝可梦受到招式的伤害而【昏厥】", byAttack],
    ["因为招式的伤害，而导致自己的宝可梦【昏厥】", byAttack],
  ]);
  let m = /^对手的战斗宝可梦(?:为|是)【(草|火|水|雷|超|斗|恶|钢|妖|龙|无色)】宝可梦$/u.exec(t);
  if (m)
    return { kind: "opponent_active_matches", predicate: predicate("attribute", energy[m[1]]) };
  m = /^这只宝可梦身上附着了(?:(\d+)个及以上)?【(草|火|水|雷|超|斗|恶|钢|妖|龙)】能量$/u.exec(t);
  if (m && (!m[1] || (Number(m[1]) >= 1 && Number(m[1]) <= 60)))
    return { kind: "gte", expr: units("self", energy[m[2]]), min: Number(m[1] ?? 1) };
  m = /^因为招式的伤害，而导致自己的【(草|火|水|雷|超|斗|恶|钢|妖|龙|无色)】宝可梦【昏厥】$/u.exec(
    t,
  );
  if (m) return { ...byAttack, predicate: predicate("attribute", energy[m[1]]) };
  m = /^自己的备战区中?有【(草|火|水|雷|超|斗|恶|钢|妖|龙|无色)】宝可梦$/u.exec(t);
  if (m) return checkBoard("self", "bench", predicate("attribute", energy[m[1]]));
  return map.get(t);
}
const scriptBonuses = new Map([
  ["自己的剩余奖赏卡张数，比对手的剩余奖赏卡张数多", ["prize-behind", [80, 90, 100]]],
  ["这只宝可梦身上放有「宝可梦道具」", ["source-tool", [40, 60, 80]]],
  ["对手的战斗宝可梦身上放有「宝可梦道具」", ["defender-tool", [80]]],
  ["这只宝可梦身上附着了特殊能量", ["source-special-energy", [90, 100, 140]]],
  ["对手的战斗宝可梦处于【中毒】状态", ["defender-poison", [60, 90, 100, 120]]],
  ["对手的战斗宝可梦处于【灼伤】状态", ["defender-burn", [40]]],
  ["对手的战斗宝可梦处于【混乱】状态", ["defender-confusion", [90]]],
  ["对手的战斗宝可梦处于特殊状态", ["defender-condition", [70, 120]]],
  ["这只宝可梦处于特殊状态", ["source-condition", [160]]],
]);
function conditional(t, d) {
  const m = /^(在上一个对手的回合，)?如果([^。]+)的话，则追加造成(\d+)伤害。$/u.exec(t);
  if (!m || !ten(m[3])) return null;
  const cond = conditionClause(m[2]);
  if (cond && !!m[1] === (cond.kind === "lost_on_last_opponent_turn"))
    return hit("damage_condition", d, {
      damageExpr: { kind: "if", cond, then: predicate("const", Number(m[3])) },
    });
  const script = !m[1] && scriptBonuses.get(m[2]);
  return script && script[1].includes(Number(m[3]))
    ? hit("damage_condition_script", d, { script: "std." + script[0] + "-" + m[3] })
    : null;
}
function coins(t, raw, d) {
  const m = /^抛掷(?:(\d+)次硬币|硬币直到出现反面)[，,](追加造成|造成)正面次数×(\d+)伤害。$/u.exec(
    t,
  );
  if (!m || !ten(m[3]) || (m[2] === "追加造成" ? !raw.endsWith("+") : raw !== m[3] + "×"))
    return null;
  if (m[1] && (Number(m[1]) < 1 || Number(m[1]) > 60)) return null;
  return hit("damage_coins", m[2] === "造成" ? 0 : d, {
    coin: { count: m[1] ? Number(m[1]) : "until_tails", per: Number(m[3]) },
  });
}
export function matchDamageTemplate(t, raw) {
  if (typeof raw !== "string" || !/^[1-9]\d*[+×-]?$/u.test(raw)) return null;
  const d = parseInt(raw, 10);
  if (d > 10000) return null;
  if (/^\d+$/u.test(raw)) {
    if (/^这个招式的伤害[，,]?不计算对手战斗宝可梦身上所附加的效果。$/u.test(t))
      return hit("ignore_defender_effects", d, { ignore: { defenderEffects: true } });
    if (/^这个招式的伤害[，,]?不计算弱点、抗性以及对手战斗宝可梦身上所附加的效果。$/u.test(t))
      return hit("ignore_defender_all", d, {
        ignore: { defenderEffects: true, weakness: true, resistance: true },
      });
    return null;
  }
  return counts(t, raw, d) ?? (raw.endsWith("+") ? conditional(t, d) : null) ?? coins(t, raw, d);
}
