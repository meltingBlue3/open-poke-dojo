import { EmptyState } from "../EmptyState";
import type { LobbyModel } from "./useLobbyState";
import { LobbyDeckCard } from "./LobbyDeckCard";

export function LobbyDeckSelector({ model }: { model: LobbyModel }) {
  const { mode, decks, createDeck, setRoute, setImportOpen, format } = model;
  return (
    <>
      {decks.length === 0 ? (
        <EmptyState
          testId="lobby-empty-state"
          icon="swords"
          title="暂无可出战卡组"
          description={
            mode === "friend_room"
              ? "创建房间或参战需要一套 60 张卡组；输入 6 位房号可直接观战。"
              : "新建或导入一套 60 张合法卡组，即可开启对战练习。"
          }
          actions={[
            {
              label: "新建卡组",
              icon: "plus",
              testId: "lobby-empty-create-btn",
              onClick: () => {
                createDeck("新建测试卡组", format, []);
                setRoute("builder");
              },
            },
            {
              label: "导入代码",
              variant: "secondary",
              icon: "import",
              testId: "lobby-empty-import-btn",
              onClick: () => setImportOpen(true),
            },
          ]}
        />
      ) : (
        <div className="deck-grid" data-testid="lobby-deck-grid">
          {decks.map((deck) => (
            <LobbyDeckCard key={deck.id} deck={deck} model={model} />
          ))}
        </div>
      )}
    </>
  );
}
