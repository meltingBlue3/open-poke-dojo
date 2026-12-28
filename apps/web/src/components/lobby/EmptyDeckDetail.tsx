import { EmptyState } from "../EmptyState";
import type { LobbyModel } from "./useLobbyState";
import { FriendRoomControls } from "./FriendRoomControls";

export function EmptyDeckDetail({ model }: { model: LobbyModel }) {
  const { mode, startNewDeckDraft, format, setImportOpen } = model;
  return (
    <div className="lobby-detail-shell">
      <div className="lobby-detail-header">
        <div className="lobby-detail-header-copy">
          <div className="lobby-detail-caption">
            {mode === "friend_room" ? "好友房与公开观战" : "当前选定卡组"}
          </div>
          <div className="lobby-detail-name">暂无可用卡组</div>
        </div>
      </div>
      <div className="lobby-detail-scroll">
        {mode === "friend_room" ? (
          <>
            <FriendRoomControls model={model} />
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
                onClick: () => startNewDeckDraft(format),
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
