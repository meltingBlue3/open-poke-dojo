import type { PlayerPrompt, SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import { UiIcon } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../../utils/battleHud";
import { resolvePromptTarget } from "../battleTypes";

export const REASON_LABELS: Record<string, string> = {
  copy_bench_attack: "选择符合条件的己方备战宝可梦的一个招式",
  copy_attack: "选择对手战斗宝可梦拥有的一个招式",
  blind_hand: "选择对手的一张背面手牌",
  optional_inspect_bench: "是否查看对手手牌，并将其中的基础宝可梦放入对手备战区？",
  recover_hand_or_deck: "选择如何回收弃牌区的宝可梦",
  optional_energy: "是否从牌库选择能量并附着？",
  optional_draw: "是否抽牌？",
  return_attachment: "是否收回能量到手牌？",
  additional_discard_cost: "是否弃置额外手牌，发动追加效果？",
  evolve_from_deck_target: "选择己方要进化的宝可梦",
  energy_move_target: "选择接收转移能量的己方宝可梦",
  optional_shuffle_source: "是否将使用招式的宝可梦及其全部附着卡洗回牌库？",
  optional_stadium_discard: "是否弃置场上的竞技场？",
  optional_search: "是否发动特性并检索牌库？",
  lock_attack: "选择对手战斗宝可梦下个回合无法使用的招式",
  counter_target_all: "选择接收伤害指示物的对手宝可梦",
  attach_energy: "选择接收能量的宝可梦",
  damage_target: "选择承受招式伤害的宝可梦",
  attach_prize_energy: "选择获得奖赏能量的宝可梦",
  counter_source: "选择移出伤害指示物的宝可梦",
  counter_target: "选择接收伤害指示物的宝可梦",
  counter_count: "选择移动的伤害指示物数量",
  heal_discard_energy: "选择附有指定能量的己方宝可梦",
  shuffle_pokemon: "选择对手的备战宝可梦洗回牌库",
  reorder_top: "查看并重排牌库顶，第 1 位为牌库最上方",
  discard_top_count: "选择要从牌库顶弃置的卡牌数量",
  swap_opponent_prize_deck_top: "选择对手的背面奖赏卡与牌库顶互换",
  borrow: "查看对手手牌并决定是否借用效果",
  reroll: "决定是否采纳当前硬币投掷结果或重掷",
  trigger: "选择要优先结算的触发效果",
  check: "结算训练家检查判定",
};

export function promptSubtitle(
  prompt: PlayerPrompt,
  reason: string | undefined,
  benchSize: number,
) {
  return reason
    ? reason === "optional_shuffle_source" && benchSize === 0
      ? `${REASON_LABELS[reason] ?? reason}（注意：己方备战区为空，洗回后将立即判负）`
      : reason === "additional_discard_cost" &&
          prompt.options.length === 1 &&
          Number(prompt.options[0]) === 1
        ? "当前只能执行追加效果，需先支付额外弃牌费用"
        : (REASON_LABELS[reason] ?? reason)
    : null;
}

const SELECTION_LABELS: Record<string, { title: string; confirm: string }> = {
  discard_bench: { title: "选择要弃置的己方备战宝可梦", confirm: "弃置所选宝可梦" },
  lost_board_energy: { title: "选择己方场上的火能量", confirm: "放入放逐区" },
  discard_hand_energy: { title: "选择手牌中的火能量", confirm: "弃置所选能量" },
  heal_bench: { title: "选择要回复全部HP的备战宝可梦", confirm: "全部回复" },
  look_trainer: { title: "查看牌库顶并选择训练家", confirm: "展示并加入手牌" },
  recover_deck_top: { title: "选择弃牌区的支援者", confirm: "展示并放回牌库顶" },
  item_cost: { title: "弃置一张物品作为费用", confirm: "确认弃置" },
  bench_opponent_hand_basics: { title: "查看对手手牌，选择基础宝可梦", confirm: "放入对手备战区" },
  inspect_discard_opponent_hand: {
    title: "查看对手手牌，选择要丢弃的卡牌",
    confirm: "弃置所选卡牌",
  },
  inspect_discard_opponent_supporters: {
    title: "查看对手手牌中的支援者",
    confirm: "弃置全部支援者",
  },
  inspect_hand_bottom_trainer: { title: "查看对手手牌，选择训练家", confirm: "放回对手牌库底" },
  exchange_prize: { title: "查看奖赏卡", confirm: "互换并重洗" },
  field_lost_zone: { title: "选择道具或竞技场", confirm: "放入放逐区" },
  field_discard: { title: "选择场上的卡牌", confirm: "放入弃牌区" },
  discard_opponent_energy: { title: "选择对手战斗宝可梦身上要弃置的能量", confirm: "弃置能量" },
  discard_attached_energy: { title: "弃置附着能量", confirm: "确认弃置" },
  discard_energy: { title: "选择要弃置的能量", confirm: "确认弃置" },
  discard_special_energy: { title: "选择要弃置的特殊能量", confirm: "确认弃置" },
  discard_typed_energy: { title: "选择要弃置的能量", confirm: "确认弃置" },
  detach_equipment: { title: "选择要弃置的附着卡", confirm: "确认弃置" },
  shuffle_energy: { title: "选择要洗回牌库的能量", confirm: "洗回牌库" },
  move_energy: { title: "选择要转移的能量", confirm: "选择移出能量" },
  transfer_energy: { title: "选择要转移的能量", confirm: "确认转移" },
  attach_effect_energy: { title: "选择要附着的能量", confirm: "选择能量" },
  return_pokemon_cost: { title: "选择要交换回牌库的宝可梦", confirm: "放回牌库" },
  discard_energy_units: { title: "弃置附着能量", confirm: "确认弃置" },
  move_basic_energy: { title: "选择要转移的基本能量", confirm: "选择移出能量" },
  pokemon: { title: "检索宝可梦", confirm: "加入手牌" },
  basic_pokemon: { title: "检索基础宝可梦", confirm: "加入手牌" },
  item: { title: "检索物品卡", confirm: "加入手牌" },
  supporter: { title: "检索支援者", confirm: "加入手牌" },
  pokemon_tool: { title: "检索宝可梦道具", confirm: "加入手牌" },
  stadium: { title: "检索竞技场", confirm: "加入手牌" },
  trainer: { title: "检索训练家卡", confirm: "加入手牌" },
  energy: { title: "检索能量卡", confirm: "加入手牌" },
  basic_energy: { title: "检索基本能量", confirm: "加入手牌" },
  special_energy: { title: "检索特殊能量", confirm: "加入手牌" },
  one_per_category: { title: "分类检索卡牌", confirm: "加入手牌" },
  fire_energy: { title: "检索火能量", confirm: "加入手牌" },
  gx_pokemon: { title: "检索宝可梦GX", confirm: "加入手牌" },
  ultra_beast: { title: "检索究极异兽", confirm: "加入手牌" },
  tag_team: { title: "检索 TAG TEAM 卡牌", confirm: "加入手牌" },
  distinct_pokemon_types: { title: "选择属性各不相同的宝可梦", confirm: "加入手牌" },
  attach_special_energy: { title: "选择要附着的特殊能量", confirm: "确认选择" },
  attach_any_energy: { title: "选择要附着的能量", confirm: "确认选择" },
  attach_top_energy: { title: "选择要附着的基本能量", confirm: "确认选择" },
  attach_top_energy_shuffle: { title: "查看牌库顶并选择要附着的能量", confirm: "确认选择" },
  search_deck_top: { title: "检索要置于牌库顶的卡牌", confirm: "确认并重洗余牌" },
  attach_distinct_energy: { title: "选择不同属性的基本能量", confirm: "确认选择" },
  look_item: { title: "查看牌库顶，选择物品", confirm: "确认并洗牌" },
  bench_basic: { title: "选择备战宝可梦", confirm: "放入备战区" },
  basic_pokemon_or_energy: { title: "选择基础宝可梦或基本能量", confirm: "加入手牌" },
  inspect_opponent: { title: "查看对手手牌", confirm: "洗回对手牌库" },
  inspect_hand: { title: "查看对手手牌", confirm: "确认选择" },
  inspect_hand_bottom: { title: "查看对手手牌", confirm: "放回对手牌库底" },
  inspect_hand_bottom_pokemon: { title: "查看对手手牌，选择宝可梦", confirm: "放回对手牌库底" },
  inspect_hand_bench_basic: { title: "查看对手手牌，选择基础宝可梦", confirm: "放入对手备战区" },
  inspect_prizes: { title: "查看奖赏卡", confirm: "确认选择" },
  evolve_from_deck_target: { title: "选择要进化的己方宝可梦", confirm: "确认目标" },
  attach_deck_energy: { title: "选择要附着的基本能量", confirm: "确认选择" },
  look_supporter: { title: "查看牌库顶，选择支援者", confirm: "确认并洗牌" },
  bench_named: { title: "选择备战宝可梦", confirm: "放入备战区" },
};

export function selectionLabels(p: PlayerPrompt) {
  if (p.filterDesc === "attach_effect_energy" && p.targetBench !== undefined)
    return { title: `备战 ${p.targetBench + 1} · 选择附着能量`, confirm: "确认附着" };
  const label =
    p.filterDesc && Object.hasOwn(SELECTION_LABELS, p.filterDesc) && SELECTION_LABELS[p.filterDesc];
  if (label) return label;
  if (p.zone === "discard") {
    if (p.filterDesc === "bench_from_discard" && p.targetSeat && p.targetSeat !== p.seat)
      return { title: "对手弃牌区", confirm: "放入对手备战区" };
    if (p.filterDesc === "bench_from_discard")
      return { title: "弃牌区选择", confirm: "放入备战区" };
    if (p.filterDesc === "recover_deck") return { title: "弃牌区回收", confirm: "洗回牌库" };
    if (p.filterDesc === "recover_hand") return { title: "弃牌区回收", confirm: "回收到手牌" };
    return { title: "弃牌区选择", confirm: "确认选择" };
  }
  if (p.zone === "attachment") return { title: "选择附着卡牌", confirm: "确认选择" };
  if (p.zone === "prizes") return { title: "查看奖赏卡", confirm: "确认选择" };
  if (p.filterDesc === "evolve_bench")
    return { title: "选择要进化的备战宝可梦", confirm: "确认目标" };
  if (p.filterDesc === "evolve_from_deck")
    return p.targetBench !== undefined
      ? { title: `备战 ${p.targetBench + 1} · 选择进化卡`, confirm: "确认选择" }
      : { title: "选择进化卡", confirm: "确认进化" };
  if (p.filterDesc === "look_top") return { title: "查看牌库顶", confirm: "加入手牌" };
  return { title: "检索卡牌", confirm: "确认检索" };
}

export function resolveTargetLabel(
  catalog: BattleCatalog,
  targetRef: string,
  seat: SeatId,
  envelope: BattleViewEnvelope,
  forceOpponentBench = false,
): string {
  return (
    resolvePromptTarget(catalog, targetRef, seat, envelope, forceOpponentBench)?.label ?? targetRef
  );
}

export function PeekToggleButton({
  show,
  isMobile,
  onTogglePeek,
}: {
  show: boolean;
  isMobile: boolean;
  onTogglePeek?: (() => void) | undefined;
}) {
  if (!show) return null;
  return (
    <button
      type="button"
      className="peek-toggle"
      data-testid="peek-board"
      title="查看战场 (Tab)"
      onClick={() => onTogglePeek?.()}
    >
      <UiIcon name="eye" size={13} />
      <span>看场</span>
      {!isMobile && <kbd>Tab</kbd>}
    </button>
  );
}

/** A filtered list keeps the original branch indices printed on the card. */
export function fallbackOptionLabel(kind: string, option: string | number, index: number) {
  if (kind === "choose_option" && typeof option === "number") return `选项 ${option + 1}`;
  return `选项 ${index + 1}（${String(option)}）`;
}

function stadiumDiscardLabel(idx: number, name: string | undefined) {
  const verb = idx ? "弃置" : "保留";
  return name ? `${verb}「${name}」` : verb + "竞技场";
}

const choiceLabels = new Map<string, readonly [string, string]>([
  ["optional_draw", ["不抽牌", "抽牌"]],
  ["return_attachment", ["不收回能量", "收回能量"]],
  ["additional_discard_cost", ["不支付额外费用", "支付额外费用"]],
  ["optional_shuffle_source", ["留在场上", "洗回牌库"]],
]);

export function genericOptionLabel(
  prompt: PlayerPrompt,
  opt: string | number,
  idx: number,
  reason: string | undefined,
  stadiumName: string | undefined,
) {
  if (prompt.attackNames?.[idx]) return prompt.attackNames[idx];
  const label = choiceLabels.get(reason ?? "")?.[Number(opt)];
  if (label) return label;
  switch (reason) {
    case "recover_hand_or_deck":
      return Number(opt) === 0 ? "将 1 张宝可梦加入手牌" : "将 3 张宝可梦洗回牌库（不足时全部）";
    case "blind_hand":
      return "手牌 " + (Number(opt) + 1);
    case "optional_named_ability":
    case "optional_inspect_bench":
    case "optional_energy":
    case "optional_search":
      return idx ? "发动特性" : "不发动";
    case "optional_stadium_discard":
      return stadiumDiscardLabel(idx, stadiumName);
    case "counter_count":
      return `移动 ${opt} 个`;
    case "discard_top_count":
      return `弃置 ${opt} 张`;
    default:
      return String(opt) === "decline"
        ? "不发动 / 保持原状"
        : String(opt) === "reroll"
          ? "发动重掷"
          : fallbackOptionLabel(prompt.kind, opt, idx);
  }
}
