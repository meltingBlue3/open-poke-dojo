import { UiIcon } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../utils/battleHud";
import { getEmbraceAbilityName } from "./presentation";
import { getEntityAtSlot, type BattlePlayerView } from "./logic/models";

export function EmbraceBanner({
  catalog,
  selfPlayer,
  sourceSlot,
  discardPsychicCount,
  onCancelMode,
}: {
  catalog: BattleCatalog;
  selfPlayer: BattlePlayerView;
  sourceSlot: number;
  discardPsychicCount: number;
  onCancelMode: () => void;
}) {
  const name = getEmbraceAbilityName(catalog, getEntityAtSlot(selfPlayer, sourceSlot)?.print);
  return (
    <div className="board-guide-banner" data-testid="board-mode-banner" data-mode="embrace">
      <div className="board-guide-text">
        <strong>{name}：点击己方高亮超属性宝可梦附着 1 张基本超能量（+20 伤害）</strong>
        <span data-testid="embrace-remaining-count">
          弃牌区剩余基本超能量：{discardPsychicCount} 张 · 可连续点击充能
        </span>
      </div>
      <div className="board-guide-actions">
        <button
          type="button"
          className="guide-btn primary"
          data-testid="embrace-done-btn"
          onClick={onCancelMode}
        >
          完成
        </button>
      </div>
    </div>
  );
}

export function EmbraceButton({
  name,
  discardPsychicCount,
  onSelect,
}: {
  name: string;
  discardPsychicCount: number;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      className="popover-act-btn ability"
      data-testid="ability-btn-embrace"
      onClick={onSelect}
    >
      <div className="popover-act-row">
        <UiIcon name="sparkles" size={13} />
        <span className="popover-act-name">特性 · {name}</span>
        <span className="popover-pill-count">弃牌超×{discardPsychicCount}</span>
      </div>
    </button>
  );
}
