import { UiIcon } from "@open-poke-dojo/ui";
import type { DeckDetailModel } from "./useLobbyState";

export function DeckDetailHeader({ model }: { model: DeckDetailModel }) {
  const { isMobile, mode, soloPreviewSlot, setMobileDrawerOpen, inspectedDeck } = model;
  return (
    <div
      style={{
        padding: "16px 16px 12px",
        borderBottom: "1px solid var(--line)",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 8,
      }}
    >
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 11.5, fontWeight: 700, color: "var(--ink2)" }}>
          {mode === "solo_mirror"
            ? `当前预览：${soloPreviewSlot === "A" ? "我方 A" : "对手 B"}`
            : "当前选定卡组"}
        </div>
        <div
          style={{
            fontSize: 16,
            fontWeight: 900,
            whiteSpace: "nowrap",
            overflow: "hidden",
            textOverflow: "ellipsis",
          }}
        >
          {inspectedDeck.name}
        </div>
      </div>
      {isMobile && (
        <button
          type="button"
          aria-label="关闭卡组详情"
          onClick={() => setMobileDrawerOpen(false)}
          style={{
            border: "1px solid var(--line)",
            borderRadius: 9,
            padding: "6px 10px",
            backgroundColor: "var(--surface2)",
            color: "var(--navy)",
            fontSize: 12,
            fontWeight: 700,
            cursor: "pointer",
            display: "inline-flex",
            alignItems: "center",
            gap: 4,
            flexShrink: 0,
          }}
        >
          <UiIcon name="close" size={14} />
        </button>
      )}
    </div>
  );
}
