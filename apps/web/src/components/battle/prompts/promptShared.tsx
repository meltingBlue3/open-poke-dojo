import type { PlayerPrompt, SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import { UiIcon } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../../utils/battleHud";
import { resolvePromptTarget } from "../battleTypes";

export const REASON_LABELS: Record<string, string> = {
  copy_bench_attack: "选择符合条件的己方备战宝可梦的一个招式",
  copy_attack: "选择对手战斗宝可梦拥有的一个招式",
  blind_hand: "选择对手的一张背面手牌",
  optional_energy: "是否从牌库选择能量并附着？",
  optional_shuffle_source: "是否将使用招式的宝可梦及其全部附着卡洗回牌库？",
  optional_stadium_discard: "是否弃置场上的竞技场？",
  optional_search: "是否发动特性并检索牌库？",
  lock_attack: "选择对手战斗宝可梦下个回合无法使用的招式",
  counter_target_all: "选择接收伤害指示物的对手宝可梦",
  attach_energy: "选择接收能量的宝可梦",
  damage_target: "选择承受招式伤害的宝可梦",
  counter_source: "选择移出伤害指示物的宝可梦",
  counter_target: "选择接收伤害指示物的宝可梦",
  counter_count: "选择移动的伤害指示物数量",
  borrow: "查看对手手牌并决定是否借用效果",
  reroll: "决定是否采纳当前硬币投掷结果或重掷",
  trigger: "选择要优先结算的触发效果",
  check: "结算训练家检查判定",
};

export function selectionLabels(p: PlayerPrompt) {
  switch (p.filterDesc) {
    case "discard_bench":
      return { title: "选择要弃置的己方备战宝可梦", confirm: "弃置所选宝可梦" };
    case "item_cost":
      return { title: "弃置一张物品作为费用", confirm: "确认弃置" };
    case "exchange_prize":
      return { title: "查看奖赏卡", confirm: "互换并重洗" };
    case "field_lost_zone":
      return { title: "选择道具或竞技场", confirm: "放入放逐区" };
    case "field_discard":
      return { title: "选择场上的卡牌", confirm: "放入弃牌区" };
    case "discard_energy_units":
      return { title: "弃置附着能量", confirm: "确认弃置" };
    case "attach_special_energy":
      return { title: "选择要附着的特殊能量", confirm: "确认选择" };
    case "attach_any_energy":
      return { title: "选择要附着的能量", confirm: "确认选择" };
    case "attach_top_energy":
      return { title: "选择要附着的基本能量", confirm: "确认选择" };
    case "attach_distinct_energy":
      return { title: "选择不同属性的基本能量", confirm: "确认选择" };
    case "look_item":
      return { title: "查看牌库顶，选择物品", confirm: "确认并洗牌" };
    case "bench_named":
    case "bench_basic":
      return { title: "选择备战宝可梦", confirm: "放入备战区" };
    case "basic_pokemon_or_energy":
      return { title: "选择基础宝可梦或基本能量", confirm: "加入手牌" };
  }
  if (p.filterDesc === "inspect_opponent")
    return { title: "查看对手手牌", confirm: "洗回对手牌库" };
  if (p.filterDesc === "attach_deck_energy")
    return { title: "选择要附着的基本能量", confirm: "确认选择" };
  if (p.filterDesc === "look_supporter")
    return { title: "查看牌库顶，选择支援者", confirm: "确认并洗牌" };
  if (p.zone === "discard") {
    if (p.filterDesc === "bench_from_discard" && p.targetSeat && p.targetSeat !== p.seat)
      return { title: "对手弃牌区", confirm: "放入对手备战区" };
    if (p.filterDesc === "bench_from_discard")
      return { title: "弃牌区选择", confirm: "放入备战区" };
    if (p.filterDesc === "recover_deck") return { title: "弃牌区回收", confirm: "洗回牌库" };
    if (p.filterDesc === "recover_hand") return { title: "弃牌区回收", confirm: "回收到手牌" };
    return { title: "弃牌区选择", confirm: "确认选择" };
  }
  if (p.filterDesc === "evolve_bench")
    return { title: "选择要进化的备战宝可梦", confirm: "确认目标" };
  if (p.filterDesc === "evolve_from_deck" && p.targetBench !== undefined)
    return { title: `备战 ${p.targetBench + 1} · 选择进化卡`, confirm: "确认选择" };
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
