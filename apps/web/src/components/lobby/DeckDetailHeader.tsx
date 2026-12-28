import { UiIcon } from "@open-poke-dojo/ui";
import type { DeckDetailModel } from "./useLobbyState";

export function DeckDetailHeader({ model }: { model: DeckDetailModel }) {
  const { isMobile, mode, soloPreviewSlot, setMobileDrawerOpen, inspectedDeck } = model;
  return (
    <div className="lobby-detail-header">
      <div className="lobby-detail-header-copy">
        <div className="lobby-detail-caption">
          {mode === "solo_mirror"
            ? `当前预览：${soloPreviewSlot === "A" ? "我方 A" : "对手 B"}`
            : "当前选定卡组"}
        </div>
        <div className="lobby-detail-name">{inspectedDeck.name}</div>
      </div>
      {isMobile && (
        <button
          type="button"
          className="lobby-drawer-close-btn"
          aria-label="关闭卡组详情"
          onClick={() => setMobileDrawerOpen(false)}
        >
          <UiIcon name="close" size={14} />
        </button>
      )}
    </div>
  );
}
