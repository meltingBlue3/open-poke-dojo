import { FormatPicker } from "../FormatPicker";
import type { MatchMode } from "@open-poke-dojo/protocol";
import { UiIcon } from "@open-poke-dojo/ui";
import type { LobbyModel } from "./useLobbyState";

const MODE_TABS: { id: MatchMode; label: string; desc: string }[] = [
  { id: "online_matchmaking", label: "在线匹配", desc: "公开实时切磋，纯粹自由练习" },
  { id: "solo_mirror", label: "双边试牌", desc: "单人操控 A / B 双方深度测牌" },
  { id: "ai_practice", label: "AI 练习", desc: "与 AI 陪练测试卡组展开" },
  { id: "friend_room", label: "好友房", desc: "6 位房号约战与好友观战" },
];

export function LobbyModeTabs({ model }: { model: LobbyModel }) {
  const {
    isMobile,
    mode,
    setMode,
    activeRoom,
    matchmakingActive,
    setFormat,
    format,
    setSoloPreviewSlot,
  } = model;
  return (
    <>
      <div className="mode-tabs">
        {MODE_TABS.map((tab, i) => (
          <button
            key={tab.id}
            title={tab.desc}
            data-testid={`mode-tab-${tab.id}`}
            className={mode === tab.id ? "mtab on" : "mtab"}
            onClick={() => {
              setMode(tab.id);
              setSoloPreviewSlot("A");
            }}
          >
            <UiIcon
              name={(["wifi", "swap", "bot", "users"] as const)[i]!}
              size={isMobile ? 17 : 20}
            />
            <b>{tab.label}</b>
          </button>
        ))}
      </div>
      <div className="format-row">
        <FormatPicker
          prefix="format-toggle"
          value={format}
          onChange={setFormat}
          disabled={Boolean(activeRoom && mode === "friend_room") || matchmakingActive}
        />
        <small style={{ color: "var(--ink2)", fontSize: 11 }}>
          {MODE_TABS.find((m) => m.id === mode)?.desc}
        </small>
      </div>
    </>
  );
}
