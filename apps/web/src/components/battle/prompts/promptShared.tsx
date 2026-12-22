import type { PlayerPrompt, SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import { UiIcon } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../../utils/battleHud";
import { resolvePromptTarget } from "../battleTypes";

export const REASON_LABELS: Record<string, string> = {
  copy_attack: "选择对手战斗宝可梦拥有的一个招式",
  blind_hand: "选择对手的一张背面手牌",
  optional_energy: "是否从牌库选择能量并附着？",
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
  if (p.filterDesc === "inspect_opponent")
    return { title: "查看对手手牌", confirm: "洗回对手牌库" };
  if (p.filterDesc === "attach_deck_energy")
    return { title: "选择要附着的基本能量", confirm: "确认选择" };
  if (p.filterDesc === "look_supporter")
    return { title: "查看牌库顶，选择支援者", confirm: "确认并洗牌" };
  if (p.zone === "discard") {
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
