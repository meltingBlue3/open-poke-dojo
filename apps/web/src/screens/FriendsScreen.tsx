import { useEffect, useRef, useState, type FormEvent } from "react";
import { TrainerAvatar, UiIcon } from "@open-poke-dojo/ui";
import { FriendListSection, FriendRequestsSection } from "../components/friends/FriendListSection";
import { ShareDeckModal } from "../components/friends/ShareDeckModal";
import "../components/friends/friendsWorkbench.css";
import { useDojoStore, type FriendItem, type UserDeck } from "../services/dojoStore";
import { useDecksQuery, useFriendsQuery } from "../services/queries";

export function FriendsScreen() {
  const account = useDojoStore((s) => s.account);
  const friendRequests = useDojoStore((s) => s.friendRequests);
  const addFriendById = useDojoStore((s) => s.addFriendById);
  const respondFriendRequest = useDojoStore((s) => s.respondFriendRequest);
  const refreshFriends = useDojoStore((s) => s.refreshFriends);
  const shareDeckWithFriend = useDojoStore((s) => s.shareDeckWithFriend);
  const challengeFriend = useDojoStore((s) => s.challengeFriend);
  const openLobbyWithMode = useDojoStore((s) => s.openLobbyWithMode);
  const showToast = useDojoStore((s) => s.showToast);

  useEffect(() => {
    void refreshFriends();
  }, [refreshFriends]);

  const { data: friends } = useFriendsQuery();
  const { data: decks } = useDecksQuery();

  const [tab, setTab] = useState<"list" | "requests">("list");
  const [searchId, setSearchId] = useState("");
  const [shareTarget, setShareTarget] = useState<FriendItem | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const copiedTimerRef = useRef<number | null>(null);

  useEffect(
    () => () => {
      if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    },
    [],
  );

  const pendingRequests = friendRequests.filter((r) => r.status === "pending");

  const handleCopyTrainerId = async () => {
    try {
      await navigator.clipboard.writeText(account.trainerId);
      showToast("已复制训练家编号");
    } catch {
      showToast(`我的训练家编号：${account.trainerId}`);
    }
    setCopiedId(true);
    if (copiedTimerRef.current !== null) window.clearTimeout(copiedTimerRef.current);
    copiedTimerRef.current = window.setTimeout(() => setCopiedId(false), 1800);
  };

  const handleAddFriend = (e: FormEvent) => {
    e.preventDefault();
    if (addFriendById(searchId)) setSearchId("");
  };

  const handleChallengeFriend = (friend: FriendItem) => {
    const myDeck = decks.find((d) => d.id === account.defaultDeckId) ?? decks[0];
    if (!myDeck) {
      showToast("请先在卡组中心创建或导入一套 60 张卡组");
      return;
    }
    void challengeFriend(friend, myDeck.id, myDeck.format);
  };

  const handleSpectate = () => {
    openLobbyWithMode("friend_room");
    showToast("输入好友的 6 位房号即可观战");
  };

  const handleSelectShareDeck = async (deck: UserDeck) => {
    if (!shareTarget) return;
    const ok = await shareDeckWithFriend(shareTarget.trainerId, deck.id);
    showToast(
      ok
        ? `已将卡组「${deck.name}」分享给 ${shareTarget.nickname}`
        : "卡组分享失败，请检查网络连接和好友关系",
    );
    setShareTarget(null);
  };

  return (
    <div className="friends-page">
      <div className="fr-grid">
        <div className="card-box friends-main-card">
          <div className="friends-tabs" role="group" aria-label="好友中心视图">
            <button
              type="button"
              aria-pressed={tab === "list"}
              className={tab === "list" ? "friends-tab-btn is-active" : "friends-tab-btn"}
              onClick={() => setTab("list")}
            >
              <span>好友列表 ({friends.length})</span>
            </button>
            <button
              type="button"
              aria-pressed={tab === "requests"}
              className={tab === "requests" ? "friends-tab-btn is-active" : "friends-tab-btn"}
              onClick={() => setTab("requests")}
            >
              <span>好友申请 ({pendingRequests.length})</span>
              {pendingRequests.length > 0 && (
                <span className="friends-tab-badge">{pendingRequests.length}</span>
              )}
            </button>
          </div>

          {tab === "list" ? (
            <FriendListSection
              friends={friends}
              onCopyMyId={() => void handleCopyTrainerId()}
              onChallenge={handleChallengeFriend}
              onSpectate={handleSpectate}
              onShare={setShareTarget}
            />
          ) : (
            <FriendRequestsSection requests={pendingRequests} onRespond={respondFriendRequest} />
          )}
        </div>

        <aside className="card-box friends-aside">
          <div className="friends-self-card">
            <TrainerAvatar attribute={account.avatar} size={44} activeTurn />
            <div className="friends-self-copy">
              <div className="friends-self-name" title={account.nickname}>
                {account.nickname}
              </div>
              <button
                type="button"
                className={copiedId ? "friends-id-pill is-copied" : "friends-id-pill"}
                data-testid="friends-copy-id-btn"
                onClick={() => void handleCopyTrainerId()}
              >
                <span>{account.trainerId}</span>
                <UiIcon name={copiedId ? "check" : "copy"} size={13} />
              </button>
            </div>
          </div>

          <div className="friends-add-section">
            <label htmlFor="friend-input" className="friends-add-label">
              添加道馆好友
            </label>
            <form onSubmit={handleAddFriend} className="friends-add-form">
              <input
                type="text"
                id="friend-input"
                className="field-control friends-id-input"
                value={searchId}
                onChange={(e) => setSearchId(e.target.value)}
                placeholder="输入对方训练家编号（如 #OPD-XXXX）"
              />
              <button type="submit" className="btn btn-navy friends-add-submit">
                添加好友
              </button>
            </form>
          </div>

          <div className="friends-divider" aria-hidden="true" />

          <button
            type="button"
            className="friends-room-shortcut"
            onClick={() => openLobbyWithMode("friend_room")}
          >
            <span className="friends-room-icon" aria-hidden="true">
              <UiIcon name="swords" size={18} />
            </span>
            <span className="friends-room-copy">
              <b>好友房约战与观战</b>
              <small>创建或输入 6 位房号实时切磋</small>
            </span>
            <UiIcon name="chevron-right" size={16} />
          </button>
        </aside>
      </div>

      <ShareDeckModal
        target={shareTarget}
        decks={decks}
        onSelectDeck={handleSelectShareDeck}
        onClose={() => setShareTarget(null)}
      />
    </div>
  );
}
