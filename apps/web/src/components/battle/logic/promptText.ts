import type { PlayerPrompt } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import type { BattleCatalog } from "../../../utils/battleHud";
import { presentationReason } from "../presentation";

function promptSourceName(envelope: BattleViewEnvelope, catalog: BattleCatalog) {
  const sourcePrint = envelope.view.promptMeta?.sourcePrint ?? envelope.view.staging.at(-1)?.print;
  const sourceName = sourcePrint ? catalog[sourcePrint]?.name : undefined;
  return sourceName;
}

function handSelectionLabel(filterDesc: string | undefined): string {
  return filterDesc === "return_pokemon_cost"
    ? "选择要放回牌库的宝可梦"
    : filterDesc === "swap_hand_deck_top"
      ? "选择与牌库顶互换的手牌"
      : filterDesc === "lost_cost"
        ? "选择要放逐的手牌"
        : filterDesc === "item_cost"
          ? "选择要弃置的物品（费用）"
          : filterDesc === "fire_energy_cost"
            ? "选择要弃置的火能量"
            : filterDesc === "energy_cost"
              ? "选择要弃置的能量"
              : filterDesc === "discard_cost" || filterDesc === "discard_hand_cards"
                ? "选择要弃置的手牌"
                : "选择手牌";
}

function describeCardSelection(prompt: PlayerPrompt, selectedCount: number): string {
  const max = prompt.exact ?? prompt.max;
  if (prompt.zone === "hand") {
    const label = handSelectionLabel(prompt.filterDesc);
    return `${label} · 已选 ${selectedCount}/${max}`;
  }
  if (prompt.filterDesc?.startsWith("look_") || prompt.filterDesc?.startsWith("attach_top_energy"))
    return `查看牌库顶 · 已选 ${selectedCount}/${max}`;
  if (prompt.zone === "prizes") return `查看奖赏卡 · 已选 ${selectedCount}/${max}`;
  if (prompt.zone === "field") return `选择场上的卡牌 · 已选 ${selectedCount}/${max}`;
  if (prompt.zone === "attachment")
    return `${prompt.filterDesc === "move_basic_energy" ? "转移附着能量" : "弃置附着能量"} · 已选 ${selectedCount} 张`;
  if (prompt.zone === "discard") return `弃牌区选择 · 已选 ${selectedCount}/${max}`;
  if (prompt.filterDesc === "tag_team") return `检索 TAG TEAM · 已选 ${selectedCount}/${max}`;
  if (prompt.filterDesc === "distinct_pokemon_types")
    return `选择不同属性的宝可梦 · 已选 ${selectedCount}/${max}`;
  if (prompt.filterDesc === "evolve_from_deck") return `选择进化卡 · 已选 ${selectedCount}/${max}`;
  return `检索卡牌 · 已选 ${selectedCount}/${max}`;
}

const RESOLVE_PEEK_SUMMARIES: Record<string, string> = {
  copy_bench_attack: "选择己方备战宝可梦的招式",
  copy_attack: "基因侵入 · 选择要借用的招式",
  borrow: "检视对手手牌 · 选择借用效果",
  reroll: "硬币判定 · 决定是否重掷",
};

export function describePeekSummary(
  prompt: PlayerPrompt | null | undefined,
  selectedCount: number,
  catalog: BattleCatalog,
  envelope: BattleViewEnvelope,
): string {
  if (!prompt) return "选择中";
  const reason = presentationReason(prompt, envelope);
  if (reason === "attach_prize_energy") return "选择获得奖赏能量的宝可梦";
  if (prompt.kind === "prize") {
    const exact = prompt.exact ?? 1;
    return `翻开奖赏卡 · 已选 ${selectedCount}/${exact}`;
  }
  if (prompt.kind === "select_cards") return describeCardSelection(prompt, selectedCount);
  if (prompt.kind === "resolve") {
    return (reason && RESOLVE_PEEK_SUMMARIES[reason]) ?? "效果裁定 · 选择结算选项";
  }
  if (prompt.kind === "overflow") {
    const exact = prompt.exact ?? prompt.max ?? 1;
    return `场上超出上限 · 已选 ${selectedCount}/${exact}`;
  }
  if (prompt.kind === "choose_order") {
    return prompt.candidates
      ? `重排牌库顶 · 共 ${prompt.options.length} 张`
      : `调整结算顺序 · 共 ${prompt.options.length} 项`;
  }
  if (reason === "discard_top_count") return "选择从牌库顶弃置的卡牌数量";
  if (reason === "swap_opponent_prize_deck_top") return "选择对手的背面奖赏卡与牌库顶互换";
  const sourceName = promptSourceName(envelope, catalog);
  const choice = (reason && PEEK_CHOICE_SUMMARIES[reason]) ?? "选择效果分支";
  return sourceName ? `${sourceName} · ${choice}` : choice;
}

const PEEK_CHOICE_SUMMARIES: Record<string, string> = {
  additional_discard_cost: "选择是否支付追加费用",
  optional_named_ability: "选择是否发动特性",
  optional_search: "选择是否发动效果",
  optional_energy: "选择是否发动特性",
  optional_inspect_bench: "选择是否发动特性",
  optional_effect: "选择是否发动效果",
  optional_draw: "选择是否抽牌",
  return_attachment: "选择是否收回能量",
  optional_stadium_discard: "选择是否弃置竞技场",
  optional_shuffle_source: "选择是否洗回牌库",
  recover_hand_or_deck: "选择回收方式",
  lock_attack: "选择封锁招式",
};

function describeTargetTitle(
  effectiveReason: string | undefined,
  prefix: string,
  envelope: BattleViewEnvelope,
  catalog: BattleCatalog,
): string {
  switch (effectiveReason) {
    case "switch_opponent":
      return `${prefix}点击对手 1 只高亮备战宝可梦换上战斗场`;
    case "switch_self":
      return `${prefix}点击己方 1 只高亮备战宝可梦换上战斗场`;
    case "return_pokemon":
      return `${prefix}点击己方 1 只高亮宝可梦放回手牌`;
    case "evolve_from_deck_target":
      return `${prefix}点击己方 1 只高亮宝可梦作为进化目标`;
    case "energy_move_target":
      return `${prefix}点击己方 1 只高亮宝可梦接收转移的能量`;
    case "place_counter":
      return `${prefix}点击对手 1 只高亮宝可梦放置伤害指示物`;
    case "attach_energy": {
      const print = envelope.view.promptMeta?.energyPrint;
      return print
        ? `为己方宝可梦附着${catalog[print]?.name ?? "能量"}`
        : prefix + "点击己方高亮宝可梦附着能量";
    }
    case "attach_prize_energy":
      return `${prefix}选择获得奖赏能量的宝可梦`;
    case "damage_target":
      return `${prefix}点击对手 1 只高亮宝可梦承受招式伤害`;
    case "counter_source":
      return `${prefix || "亢奋脑力："}（1/3）点击己方 1 只带伤宝可梦作为移出来源`;
    case "counter_target":
      return `${prefix || "亢奋脑力："}（2/3）点击对手 1 只宝可梦作为接收目标`;
    case "counter_target_all":
      return `${prefix}选择对手 1 只宝可梦接收伤害指示物`;
    default:
      return `${prefix}点击棋盘上高亮的宝可梦作为目标`;
  }
}

function describeBenchTitle(prompt: PlayerPrompt, prefix: string, envelope: BattleViewEnvelope) {
  const max = prompt.exact ?? prompt.max;
  const target = prompt.targetSeat ?? envelope.view.promptMeta?.targetSeat ?? prompt.seat;
  const side = target === prompt.seat ? "己方" : "对手";
  if (prompt.filterDesc === "keep_bench") return `${prefix}保留${side} ${max} 只备战`;
  if (target !== prompt.seat) return `${prefix}选择对手 ${max} 只备战`;
  if (prompt.filterDesc === "heal_bench") return `${prefix}选择 ${max} 只备战宝可梦，回复全部HP`;
  if (prompt.filterDesc === "discard_bench") return `${prefix}选择己方 ${max} 只备战宝可梦弃置`;
  if (prompt.filterDesc === "evolve_bench" || prompt.filterDesc === "evolve_from_deck")
    return `${prefix || "进化："}点击己方最多 ${max} 只备战宝可梦作为进化目标`;
  return `${prefix}选择己方最多 ${max} 只备战宝可梦`;
}
export function describeBoardPromptTitle(
  prompt: PlayerPrompt,
  envelope: BattleViewEnvelope,
  catalog: BattleCatalog,
): string {
  const sourceName = promptSourceName(envelope, catalog);
  const prefix = sourceName ? `${sourceName}：` : "";
  const effectiveReason = presentationReason(prompt, envelope);

  if (prompt.kind === "promote") {
    return "战斗宝可梦已离场 · 点击己方高亮备战宝可梦推上战斗场";
  }
  if (prompt.kind === "select_cards" && prompt.zone === "bench")
    return describeBenchTitle(prompt, prefix, envelope);
  if (prompt.kind === "overflow" && prompt.overflow?.kind === "bench") {
    const exact = prompt.exact ?? prompt.max ?? 1;
    return `${prefix || "备战区超出上限："}点击己方 ${exact} 只高亮备战宝可梦将其弃置`;
  }
  if (prompt.kind === "allocate_counters") {
    const hasNonOppBench = prompt.options.some((opt) => {
      const ref = String(opt);
      return (
        /:active:/u.test(ref) ||
        /^(A|B)-\d+-0$/u.test(ref) ||
        (prompt.targetSeat !== undefined && prompt.targetSeat === prompt.seat)
      );
    });
    return hasNonOppBench
      ? `${prefix}在高亮宝可梦上原位分配伤害指示物`
      : `${prefix}在对手高亮备战宝可梦上原位分配伤害指示物`;
  }
  if (prompt.kind === "choose_option" && effectiveReason === "counter_count") {
    return `${prefix || "亢奋脑力："}选择转移的伤害指示物数量`;
  }
  if (prompt.kind === "select_target")
    return describeTargetTitle(effectiveReason, prefix, envelope, catalog);
  return `${prefix}请在棋盘上完成选择`;
}
