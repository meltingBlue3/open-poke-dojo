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
  burst_energy_target: "选择获得奖赏能量的宝可梦",
  counter_source: "选择移出伤害指示物的宝可梦",
  counter_target: "选择接收伤害指示物的宝可梦",
  counter_count: "选择移动的伤害指示物数量",
  borrow: "查看对手手牌并决定是否借用效果",
  reroll: "决定是否采纳当前硬币投掷结果或重掷",
  trigger: "选择要优先结算的触发效果",
  check: "结算训练家检查判定",
};

export function selectionLabels(p: PlayerPrompt) {
  if (p.filterDesc === "attach_effect_energy" && p.targetBench !== undefined)
    return { title: `备战 ${p.targetBench + 1} · 选择附着能量`, confirm: "确认附着" };
  switch (p.filterDesc) {
    case "discard_bench":
      return { title: "选择要弃置的己方备战宝可梦", confirm: "弃置所选宝可梦" };
    case "lost_board_energy":
      return { title: "选择己方场上的火能量", confirm: "放入放逐区" };
    case "discard_hand_energy":
      return { title: "选择手牌中的火能量", confirm: "弃置所选能量" };
    case "heal_bench":
      return { title: "选择要回复全部HP的备战宝可梦", confirm: "全部回复" };
    case "look_trainer":
      return { title: "查看牌库顶并选择训练家", confirm: "展示并加入手牌" };
    case "recover_deck_top":
      return { title: "选择弃牌区的支援者", confirm: "展示并放回牌库顶" };
    case "item_cost":
      return { title: "弃置一张物品作为费用", confirm: "确认弃置" };
    case "bench_opponent_hand_basics":
      return { title: "查看对手手牌，选择基础宝可梦", confirm: "放入对手备战区" };
    case "inspect_discard_opponent_supporters":
      return { title: "查看对手手牌中的支援者", confirm: "弃置全部支援者" };
    case "exchange_prize":
      return { title: "查看奖赏卡", confirm: "互换并重洗" };
    case "field_lost_zone":
      return { title: "选择道具或竞技场", confirm: "放入放逐区" };
    case "field_discard":
      return { title: "选择场上的卡牌", confirm: "放入弃牌区" };
    case "discard_opponent_energy":
      return { title: "选择对手战斗宝可梦身上要弃置的能量", confirm: "弃置能量" };
    case "attach_effect_energy":
      return { title: "选择要附着的能量", confirm: "选择能量" };
    case "return_pokemon_cost":
      return { title: "选择要交换回牌库的宝可梦", confirm: "放回牌库" };
    case "discard_energy_units":
      return { title: "弃置附着能量", confirm: "确认弃置" };
    case "move_basic_energy":
      return { title: "选择要转移的基本能量", confirm: "选择移出能量" };
    case "fire_energy":
      return { title: "检索火能量", confirm: "加入手牌" };
    case "gx_pokemon":
      return { title: "检索宝可梦GX", confirm: "加入手牌" };
    case "ultra_beast":
      return { title: "检索究极异兽", confirm: "加入手牌" };
    case "tag_team":
      return { title: "检索 TAG TEAM 卡牌", confirm: "加入手牌" };
    case "distinct_pokemon_types":
      return { title: "选择属性各不相同的宝可梦", confirm: "加入手牌" };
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
