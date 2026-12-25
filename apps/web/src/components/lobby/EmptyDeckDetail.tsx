import { EmptyState } from "../EmptyState";
import type { LobbyModel } from "./useLobbyState";
import { FriendRoomControls } from "./FriendRoomControls";

export function EmptyDeckDetail({ model }: { model: LobbyModel }) {
  const { mode, createDeck, setRoute, format, setImportOpen } = model;
  return (
    <div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0 }}>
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
            {mode === "friend_room" ? "好友房与公开观战" : "当前选定卡组"}
          </div>
          <div style={{ fontSize: 16, fontWeight: 900 }}>暂无可用卡组</div>
        </div>
      </div>
      <div
        style={{
          flex: 1,
          overflowY: "auto",
          padding: 16,
          display: "flex",
          flexDirection: "column",
          gap: 14,
        }}
      >
        {mode === "friend_room" ? (
          <>
            {<FriendRoomControls model={model} />}
            <EmptyState
              compact
              icon="eye"
              title="观战无需自备 60 张卡组"
              description="输入 6 位房号即可实时观战；若需创建房间或参战，请先新建或导入卡组。"
            />
          </>
        ) : (
          <EmptyState
            compact
            icon="cards"
            title="尚未选择出战卡组"
            description="新建或导入一套 60 张合法卡组后，可在此查看卡表配比并开启对局。"
            actions={[
              {
                label: "新建卡组",
                icon: "plus",
                onClick: () => {
                  createDeck("新建测试卡组", format, []);
                  setRoute("builder");
                },
              },
              {
                label: "导入代码",
                variant: "secondary",
                icon: "import",
                onClick: () => setImportOpen(true),
              },
            ]}
          />
        )}
      </div>
    </div>
  );
}
