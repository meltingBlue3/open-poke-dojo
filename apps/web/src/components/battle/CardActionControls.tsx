import { UiIcon } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../utils/battleHud";
import { actionName } from "./presentation";
import { type BoardInteractionMode, getEntityAtSlot, type BattlePlayerView } from "./logic/models";

export function CardActionBanner({
  catalog,
  selfPlayer,
  mode,
  scriptChoiceCount,
  onCancelMode,
}: {
  catalog: BattleCatalog;
  selfPlayer: BattlePlayerView;
  mode: Extract<BoardInteractionMode, { kind: "card_action" }>;
  scriptChoiceCount: number;
  onCancelMode: () => void;
}) {
  const host = getEntityAtSlot(selfPlayer, mode.sourceSlot);
  const print = mode.attachment === undefined ? host?.print : host?.attachments[mode.attachment];
  const name = actionName(catalog, print, mode.scriptId);
  return (
    <div className="board-guide-banner" data-testid="board-mode-banner" data-mode="card_action">
      <div className="board-guide-text">
        <strong>{name} · 点击己方高亮的宝可梦</strong>
        <span data-testid="card-action-remaining-count">可选 {scriptChoiceCount} 项</span>
      </div>
      <div className="board-guide-actions">
        <button
          type="button"
          className="guide-btn primary"
          data-testid="card-action-done-btn"
          onClick={onCancelMode}
        >
          完成
        </button>
      </div>
    </div>
  );
}

export function CardActionButton({
  name,
  scriptChoiceCount,
  onSelect,
}: {
  name: string;
  scriptChoiceCount: number;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      className="popover-act-btn ability"
      data-testid="ability-btn-script"
      onClick={onSelect}
    >
      <div className="popover-act-row">
        <UiIcon name="sparkles" size={13} />
        <span className="popover-act-name">特性 · {name}</span>
        {scriptChoiceCount > 0 && (
          <span className="popover-pill-count">可选×{scriptChoiceCount}</span>
        )}
      </div>
    </button>
  );
}
