import { useEffect, useState, type FormEvent } from "react";
import { CARD_CATALOG } from "../services/catalog";
import { CardFace, TrainerAvatar, UiIcon } from "@open-poke-dojo/ui";
import { useDojoStore, type FriendItem } from "../services/dojoStore";
import { useDecksQuery, useFriendsQuery } from "../services/queries";
import { useIsMobile } from "../hooks/useViewport";
import { EmptyState } from "../components/EmptyState";

export function FriendsScreen() {
  const isMobile = useIsMobile();
  const account = useDojoStore((s) => s.account);
  const friendRequests = useDojoStore((s) => s.friendRequests);
  const addFriendById = useDojoStore((s) => s.addFriendById);
  const respondFriendRequest = useDojoStore((s) => s.respondFriendRequest);
  const refreshFriends = useDojoStore((s) => s.refreshFriends);
  const shareDeckWithFriend = useDojoStore((s) => s.shareDeckWithFriend);
  const challengeFriend = useDojoStore((s) => s.challengeFriend);
  const openLobbyWithMode = useDojoStore((s) => s.openLobbyWithMode);
  const showToast = useDojoStore((s) => s.showToast);
  const setZoomCard = useDojoStore((s) => s.setZoomCard);

  useEffect(() => {
    void refreshFriends();
  }, [refreshFriends]);

  const { data: friends } = useFriendsQuery();
  const { data: decks } = useDecksQuery();

  const [tab, setTab] = useState<"list" | "requests">("list");
  const [searchId, setSearchId] = useState("");
  const [shareTarget, setShareTarget] = useState<FriendItem | null>(null);

  const pendingRequests = friendRequests.filter((r) => r.status === "pending");
  const onlineGroup = friends.filter((f) => f.status !== "offline");
  const offlineGroup = friends.filter((f) => f.status === "offline");

  const handleAddFriend = (e: FormEvent) => {
    e.preventDefault();
    if (addFriendById(searchId)) setSearchId("");
  };

  const renderFriendCard = (friend: FriendItem) => (
    <div
      key={friend.trainerId}
      style={{
        backgroundColor: "var(--surface2)",
        borderRadius: 18,
        padding: 10,
        border: "1px solid var(--line)",
        display: "flex",
        flexDirection: isMobile ? "column" : "row",
        alignItems: isMobile ? "stretch" : "center",
        justifyContent: "space-between",
        gap: 12,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
        <TrainerAvatar
          attribute={friend.avatar}
          size={36}
          activeTurn={friend.status === "online"}
        />
        <div style={{ minWidth: 0 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontSize: 15, fontWeight: 800 }}>{friend.nickname}</span>
            <span style={{ fontSize: 11.5, color: "var(--ink3)", fontWeight: 700 }}>
              {friend.trainerId}
            </span>
            <span
              style={{
                fontSize: 10.5,
                fontWeight: 800,
                padding: "2px 7px",
                borderRadius: 999,
                backgroundColor:
                  friend.status === "online"
                    ? "#e6f8f1"
                    : friend.status === "in_match"
                      ? "#e7f1fe"
                      : "var(--surface2)",
                color:
                  friend.status === "online"
                    ? "var(--mint-d)"
                    : friend.status === "in_match"
                      ? "var(--blue)"
                      : "var(--ink3)",
              }}
            >
              {friend.status === "online"
                ? "在线"
                : friend.status === "in_match"
                  ? "对战中"
                  : "离线"}
            </span>
          </div>
          <div style={{ fontSize: 12, color: "var(--ink2)", marginTop: 3 }}>
            常用卡组：{friend.favoriteDeckName}
          </div>
        </div>
      </div>

      {/* Favorite Deck Mini Cards */}
      <div
        style={{ display: "flex", alignItems: "center", gap: 10, justifyContent: "space-between" }}
      >
        <div style={{ display: "flex", gap: 4 }}>
          {friend.favoriteCardPrints.slice(0, 3).map((pid) => {
            const c = CARD_CATALOG[pid];
            if (!c) return null;
            return (
              <CardFace
                key={pid}
                card={c}
                width={34}
                density="micro"
                onClick={() => setZoomCard(c)}
              />
            );
          })}
        </div>

        <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
          <button
            type="button"
            onClick={() => {
              const myDeck = decks.find((d) => d.id === account.defaultDeckId) ?? decks[0];
              if (!myDeck) {
                showToast("请先在卡组中心创建或导入一套 60 张卡组");
                return;
              }
              void challengeFriend(friend, myDeck.id, myDeck.format);
            }}
            style={{
              border: "none",
              borderRadius: 10,
              padding: "7px 11px",
              backgroundColor: "var(--yellow)",
              color: "var(--navy)",
              fontSize: 12,
              fontWeight: 900,
              cursor: "pointer",
            }}
          >
            约战
          </button>
          {friend.status === "in_match" && (
            <button
              type="button"
              onClick={() => {
                openLobbyWithMode("friend_room");
                showToast("输入好友的 6 位房号即可观战");
              }}
              style={{
                border: "1px solid var(--line)",
                borderRadius: 10,
                padding: "7px 10px",
                backgroundColor: "var(--surface2)",
                color: "var(--navy)",
                fontSize: 12,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              观战
            </button>
          )}
          <button
            type="button"
            onClick={() => setShareTarget(friend)}
            style={{
              border: "1px solid var(--line)",
              borderRadius: 10,
              padding: "7px 10px",
              backgroundColor: "var(--surface)",
              color: "var(--navy)",
              fontSize: 12,
              fontWeight: 700,
              cursor: "pointer",
            }}
          >
            分享卡组
          </button>
        </div>
      </div>
    </div>
  );

  return (
    <div
      style={{
        padding: 0,
        width: "100%",
        margin: "0 auto",
      }}
    >
      <div
        style={{
          display: "flex",
          justifyContent: "flex-end",
          alignItems: "center",
          marginBottom: 14,
        }}
      >
        <button
          className="btn btn-y btn-sm"
          onClick={() => document.getElementById("friend-input")?.focus()}
        >
          添加好友
        </button>
      </div>
      <div className="fr-grid">
        <div className="card-box">
          {/* Tabs */}
          <div
            style={{
              display: "inline-flex",
              gap: 6,
              backgroundColor: "var(--surface)",
              padding: 4,
              borderRadius: 12,
              border: "1px solid var(--line)",
              marginBottom: 16,
            }}
          >
            <button
              type="button"
              onClick={() => setTab("list")}
              style={{
                border: "none",
                borderRadius: 9,
                padding: "7px 14px",
                backgroundColor: tab === "list" ? "var(--navy)" : "transparent",
                color: tab === "list" ? "#ffffff" : "var(--ink2)",
                fontWeight: 800,
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              好友列表 ({friends.length})
            </button>
            <button
              type="button"
              onClick={() => setTab("requests")}
              style={{
                border: "none",
                borderRadius: 9,
                padding: "7px 14px",
                backgroundColor: tab === "requests" ? "var(--navy)" : "transparent",
                color: tab === "requests" ? "#ffffff" : "var(--ink2)",
                fontWeight: 800,
                fontSize: 13,
                cursor: "pointer",
              }}
            >
              好友申请 ({pendingRequests.length})
            </button>
          </div>

          {tab === "list" ? (
            friends.length === 0 ? (
              <EmptyState
                testId="friends-empty-state"
                icon="friends"
                title="还没有道馆好友"
                description="复制你的训练家编号发给好友，或在右侧输入对方编号发起申请。"
                actions={[
                  {
                    label: "输入编号添加好友",
                    icon: "plus",
                    testId: "friends-empty-focus-input-btn",
                    onClick: () => document.getElementById("friend-input")?.focus(),
                  },
                ]}
              />
            ) : (
              <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
                <section>
                  <div
                    style={{
                      fontSize: 13,
                      fontWeight: 800,
                      color: "var(--ink2)",
                      marginBottom: 10,
                    }}
                  >
                    在线与对战中 ({onlineGroup.length})
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    {onlineGroup.map(renderFriendCard)}
                  </div>
                </section>
                <section>
                  <div
                    style={{
                      fontSize: 13,
                      fontWeight: 800,
                      color: "var(--ink2)",
                      marginBottom: 10,
                    }}
                  >
                    离线 ({offlineGroup.length})
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                    {offlineGroup.map(renderFriendCard)}
                  </div>
                </section>
              </div>
            )
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {pendingRequests.length === 0 ? (
                <EmptyState
                  compact
                  testId="friend-requests-empty-state"
                  icon="users"
                  title="暂无待处理的好友申请"
                  description="收到其他训练家的好友申请后会显示在这里。"
                />
              ) : (
                pendingRequests.map((req) => (
                  <div
                    key={req.id}
                    style={{
                      backgroundColor: "var(--surface)",
                      borderRadius: 16,
                      padding: 14,
                      border: "1px solid var(--line)",
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      flexWrap: "wrap",
                      gap: 10,
                    }}
                  >
                    <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                      <TrainerAvatar attribute={req.avatar} size={42} />
                      <div>
                        <div style={{ fontSize: 14.5, fontWeight: 800 }}>
                          {req.fromNickname}{" "}
                          <span style={{ fontSize: 12, color: "var(--ink3)" }}>
                            {req.fromTrainerId}
                          </span>
                        </div>
                        <div style={{ fontSize: 12, color: "var(--ink2)", marginTop: 2 }}>
                          {req.note}
                        </div>
                      </div>
                    </div>
                    <div style={{ display: "flex", gap: 8 }}>
                      <button
                        type="button"
                        onClick={() => respondFriendRequest(req.id, true)}
                        style={{
                          border: "none",
                          borderRadius: 10,
                          padding: "7px 14px",
                          backgroundColor: "var(--yellow)",
                          color: "var(--navy)",
                          fontWeight: 900,
                          cursor: "pointer",
                        }}
                      >
                        通过
                      </button>
                      <button
                        type="button"
                        onClick={() => respondFriendRequest(req.id, false)}
                        style={{
                          border: "1px solid var(--line)",
                          borderRadius: 10,
                          padding: "7px 14px",
                          backgroundColor: "var(--surface)",
                          color: "var(--ink2)",
                          fontWeight: 700,
                          cursor: "pointer",
                        }}
                      >
                        忽略
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
        <aside className="card-box">
          <div className="box-hd">
            <h3>我的训练家编号</h3>
            <button
              className="link-btn"
              onClick={() => navigator.clipboard?.writeText(account.trainerId)}
            >
              {account.trainerId}
            </button>
          </div>
          <form onSubmit={handleAddFriend} style={{ display: "flex", gap: 8, marginBottom: 16 }}>
            <input
              type="text"
              id="friend-input"
              value={searchId}
              onChange={(e) => setSearchId(e.target.value)}
              placeholder="输入训练家编号"
              style={{
                flex: 1,
                border: "1.5px solid var(--line)",
                borderRadius: 12,
                padding: "10px 14px",
                fontSize: 13.5,
                backgroundColor: "var(--surface)",
              }}
            />
            <button
              type="submit"
              style={{
                border: "none",
                borderRadius: 12,
                padding: "0 18px",
                backgroundColor: "var(--navy)",
                color: "#ffffff",
                fontWeight: 800,
                fontSize: 13.5,
                cursor: "pointer",
              }}
            >
              添加好友
            </button>
          </form>

          <button
            className="btn btn-navy btn-full"
            onClick={() => openLobbyWithMode("friend_room")}
          >
            好友房
          </button>
        </aside>
      </div>
      {/* Share Deck Modal */}
      {shareTarget && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setShareTarget(null)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 80,
            backgroundColor: "rgba(15,25,45,0.58)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "min(92vw, 440px)",
              backgroundColor: "var(--surface)",
              borderRadius: 20,
              padding: 20,
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 12,
              }}
            >
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 900 }}>
                向 {shareTarget.nickname} 分享卡组
              </h3>
              <button
                type="button"
                onClick={() => setShareTarget(null)}
                style={{ border: "none", background: "none", cursor: "pointer" }}
              >
                <UiIcon name="close" size={18} />
              </button>
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
              {decks.length === 0 ? (
                <EmptyState
                  compact
                  icon="cards"
                  title="暂无可分享的卡组"
                  description="先创建或导入一套卡组，再分享给好友。"
                />
              ) : (
                decks.map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={async () => {
                      const ok = await shareDeckWithFriend(shareTarget.trainerId, d.id);
                      showToast(
                        ok
                          ? `已将卡组「${d.name}」分享给 ${shareTarget.nickname}`
                          : "卡组分享失败，请检查网络连接和好友关系",
                      );
                      setShareTarget(null);
                    }}
                    style={{
                      border: "1px solid var(--line)",
                      borderRadius: 12,
                      padding: "10px 14px",
                      backgroundColor: "var(--surface2)",
                      textAlign: "left",
                      fontWeight: 800,
                      fontSize: 13.5,
                      cursor: "pointer",
                    }}
                  >
                    {d.name}
                  </button>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Spectate Preview Modal */}
    </div>
  );
}
