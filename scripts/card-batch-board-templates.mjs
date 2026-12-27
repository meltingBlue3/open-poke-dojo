const energy = { 草: 1, 火: 2, 水: 3, 雷: 4, 超: 5, 斗: 6, 恶: 7, 钢: 8, 妖: 9, 龙: 10, 无色: 11 };
const hp = (n) => /^[1-9]\d*0$/u.test(n) && Number(n) <= 990;
const qty = (n) => /^[1-9]\d*$/u.test(n) && Number(n) <= 60;
const after = (tag, damage, ...a5Effect) => ({ tag, fields: { damage, a5Effect } });
const hit = (tag, damage, fields) => ({ tag, fields: { damage, ...fields } });
const stadium = () => ({ kind: "remove_field_card", targets: ["stadium"], destination: "discard" });
const switchSelf = () => ({ kind: "switch_active", side: "self", target: "active" });

function boardControl(t, d) {
  if (/^将这只宝可梦身上附着的能量[，,]?全部放于弃牌区。$/u.test(t))
    return after("discard_attached_energy", d, {
      kind: "discard_attached_energy",
      target: "active",
      count: "all",
    });
  if (/^在下一个对手的回合[，,]?受到这个招式影响的宝可梦[，,]?无法撤退。$/u.test(t))
    return after("cannot_retreat", d, {
      kind: "modifier",
      side: "opponent",
      modifier: {
        kind: "cannot_retreat",
        scope: "entity",
        duration: "until_end_of_opponent_next_turn",
        value: 1,
      },
    });
  if (/^若希望[，,]?可将这只宝可梦与备战宝可梦互换。$/u.test(t))
    return after("optional_switch", d, {
      kind: "conditional",
      condition: "has_bench",
      then: [{ kind: "optional", nodes: [switchSelf()] }],
    });
  if (t === "将场上的竞技场放于弃牌区。") return after("discard_stadium", d, stadium());
  if (/^若希望[，,]?可将场上的竞技场放于弃牌区。$/u.test(t))
    return after("optional_discard_stadium", d, { kind: "optional", nodes: [stadium()] });
  if (/^选择对手战斗宝可梦身上附着的1个特殊能量[，,]?放于弃牌区。$/u.test(t))
    return after("discard_special_energy", d, {
      kind: "discard_attached_energy",
      target: "opponent_active",
      count: 1,
      specialOnly: true,
    });
  const m =
    /^选择这只宝可梦身上附着的(\d+)个【(草|火|水|雷|超|斗|恶|钢|妖|龙|无色)】能量[，,]?放于弃牌区。$/u.exec(
      t,
    );
  if (m && qty(m[1]))
    return after("discard_typed_energy", d, {
      kind: "behavior",
      id: "std.discard-source-typed-energy",
      params: { amount: Number(m[1]), attribute: energy[m[2]] },
    });
  return null;
}

function healing(t, d) {
  let m = /^回复自己1只(备战)?宝可梦「(\d+)」HP。$/u.exec(t);
  if (m && hp(m[2]))
    return after("heal_selected", d, {
      kind: "behavior",
      id: "std.heal-selected-pokemon",
      params: { amount: Number(m[2]), benchOnly: !!m[1] },
    });
  m = /^(?:将自己所有宝可梦的HP[，,]各回复「(\d+)」|回复自己所有宝可梦的HP各「(\d+)」)。$/u.exec(t);
  if (m && hp(m[1] ?? m[2]))
    return after("heal_team", d, {
      kind: "heal",
      target: "own_board",
      amount: Number(m[1] ?? m[2]),
    });
  m = /^令这只宝可梦陷入【睡眠】状态。回复这只宝可梦「(\d+)」HP。$/u.exec(t);
  if (m && hp(m[1]))
    return after(
      "sleep_then_heal",
      d,
      { kind: "condition", side: "self", spec: { kind: "sleep" } },
      { kind: "heal", target: "source", amount: Number(m[1]) },
    );
  m = /^将自己的1只备战宝可梦的HP[，,]全部回复。$/u.exec(t);
  if (m)
    return after("heal_all_selected_bench", d, {
      kind: "heal",
      target: "bench",
      amount: "all",
      count: 1,
    });
  return null;
}

function damageAndCounters(t, d) {
  let m =
    /^给对手所有的?备战宝可梦[，,]?也各造成(\d+)伤害。\[备战宝可梦不计算弱点、抗性。\]$/u.exec(t);
  if (m && d > 0 && hp(m[1]))
    return hit("bench_extra_all", d, { targets: { benchDamage: Number(m[1]), all: true } });
  m =
    /^给自己所有的?备战宝可梦[，,]?也各造成(\d+)伤害。(?:\[备战宝可梦不计算弱点、抗性。\])?$/u.exec(
      t,
    );
  if (m && d > 0 && hp(m[1]))
    return hit("recoil_bench_all", d, { recoil: { bench: Number(m[1]) } });
  m =
    /^给对手的([1-8])只备战宝可梦[，,]?也(?:各)?造成(\d+)伤害。\[备战宝可梦不计算弱点、抗性。\]$/u.exec(
      t,
    );
  if (m && d > 0 && hp(m[2]) && (m[1] === "1" || t.includes("也各造成")))
    return hit("bench_extra", d, { targets: { benchDamage: Number(m[2]), count: Number(m[1]) } });
  m = /^将(\d+)个伤害指示物[，,]以任意方式放置于对手的(备战)?宝可梦身上。$/u.exec(t);
  if (m && qty(m[1]))
    return after("allocate_counters", d, {
      kind: "allocate_damage_counters",
      zone: m[2] ? "bench" : "board",
      total: Number(m[1]),
    });
  return null;
}

function nextRetreat() {
  return {
    kind: "modifier",
    side: "opponent",
    modifier: {
      kind: "cannot_retreat",
      scope: "entity",
      duration: "until_end_of_opponent_next_turn",
      value: 1,
    },
  };
}
function exactCounterAndCondition(t, d) {
  let m = /^给对手的战斗宝可梦身上[，,]放置(\d+)个伤害指示物。$/u.exec(t);
  if (m && qty(m[1]))
    return after("active_counters", d, {
      kind: "behavior",
      id: "std.place-opposing-active-counters",
      params: { count: Number(m[1]) },
    });
  m = /^给对手的1只宝可梦身上[，,]放置(\d+)个伤害指示物。$/u.exec(t);
  if (m && qty(m[1]))
    return after(
      "target_counters",
      d,
      { kind: "select_target", side: "opponent", zone: "board" },
      { kind: "place_counter", count: Number(m[1]) },
    );
  m = /^给对手所有的宝可梦身上[，,]各放置(\d+)个伤害指示物。$/u.exec(t);
  if (m && qty(m[1]))
    return after("opposing_board_counters", d, {
      kind: "sequence",
      forEach: "opponent",
      nodes: [{ kind: "place_counter", count: Number(m[1]) }],
    });
  m =
    /^令对手的战斗宝可梦陷入【(中毒|灼伤|睡眠|麻痹|混乱)】状态。在下一个对手的回合[，,]?受到这个招式影响的宝可梦[，,]?无法撤退。$/u.exec(
      t,
    );
  const statuses = {
    中毒: "poison",
    灼伤: "burn",
    睡眠: "sleep",
    麻痹: "paralysis",
    混乱: "confusion",
  };
  if (m)
    return after(
      "condition_and_retreat_lock",
      d,
      { kind: "condition", side: "opponent", spec: { kind: statuses[m[1]] } },
      nextRetreat(),
    );
  return null;
}

export function boardAttackTemplate(t, raw) {
  if (
    typeof t !== "string" ||
    typeof raw !== "string" ||
    (raw !== "none" && !/^[1-9]\d*$/u.test(raw))
  )
    return null;
  const d = raw === "none" ? 0 : Number(raw);
  if (!Number.isSafeInteger(d)) return null;
  return (
    boardControl(t, d) ?? healing(t, d) ?? damageAndCounters(t, d) ?? exactCounterAndCondition(t, d)
  );
}
