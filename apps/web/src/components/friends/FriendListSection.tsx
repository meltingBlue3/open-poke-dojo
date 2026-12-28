import { TrainerAvatar, UiIcon } from "@open-poke-dojo/ui";
import type { FriendItem, FriendRequestItem } from "../../services/dojoStore";
import { EmptyState } from "../EmptyState";

const STATUS_META: Record<FriendItem["status"], { label: string; tone: string }> = {
  online: { label: "在线", tone: "is-online" },
  in_match: { label: "对战中", tone: "is-busy" },
  offline: { label: "离线", tone: "is-offline" },
};

function FriendRow({
  friend,
  onChallenge,
  onSpectate,
  onShare,
}: {
  friend: FriendItem;
  onChallenge: (friend: FriendItem) => void;
  onSpectate: () => void;
  onShare: (friend: FriendItem) => void;
}) {
  const meta = STATUS_META[friend.status];
  return (
    <article className={`friends-row ${meta.tone}`}>
      <div className="friends-row-identity">
        <TrainerAvatar
          attribute={friend.avatar}
          size={40}
          activeTurn={friend.status === "online"}
        />
        <div className="friends-row-copy">
          <div className="friends-row-title">
            <b title={friend.nickname}>{friend.nickname}</b>
            <span className="friends-row-id">{friend.trainerId}</span>
            <span className={`friends-status-pill ${meta.tone}`}>{meta.label}</span>
          </div>
          <div className="friends-row-deck">常用卡组：{friend.favoriteDeckName}</div>
        </div>
      </div>

      <div className="friends-row-actions">
        <button type="button" className="btn btn-y btn-sm" onClick={() => onChallenge(friend)}>
          <UiIcon name="swords" size={13} />
          约战
        </button>
        {friend.status === "in_match" && (
          <button type="button" className="btn btn-ghost btn-sm" onClick={onSpectate}>
            <UiIcon name="eye" size={13} />
            观战
          </button>
        )}
        <button type="button" className="btn btn-line btn-sm" onClick={() => onShare(friend)}>
          <UiIcon name="share" size={13} />
          分享卡组
        </button>
      </div>
    </article>
  );
}

export function FriendListSection({
  friends,
  onCopyMyId,
  onChallenge,
  onSpectate,
  onShare,
}: {
  friends: FriendItem[];
  onCopyMyId: () => void;
  onChallenge: (friend: FriendItem) => void;
  onSpectate: () => void;
  onShare: (friend: FriendItem) => void;
}) {
  if (friends.length === 0) {
    return (
      <EmptyState
        testId="friends-empty-state"
        icon="friends"
        title="还没有道馆好友"
        description="复制你的训练家编号发给好友，或在添加好友面板输入对方编号。"
        actions={[
          {
            label: "复制我的编号",
            icon: "copy",
            variant: "secondary",
            testId: "friends-empty-copy-id-btn",
            onClick: onCopyMyId,
          },
        ]}
      />
    );
  }

  const onlineGroup = friends.filter((f) => f.status !== "offline");
  const offlineGroup = friends.filter((f) => f.status === "offline");

  return (
    <div className="friends-groups">
      {onlineGroup.length > 0 && (
        <section className="friends-group">
          <div className="friends-group-hd">
            <span className="friends-group-dot is-online" aria-hidden="true" />
            <span>在线与对战中 ({onlineGroup.length})</span>
          </div>
          <div className="friends-list">
            {onlineGroup.map((friend) => (
              <FriendRow
                key={friend.trainerId}
                friend={friend}
                onChallenge={onChallenge}
                onSpectate={onSpectate}
                onShare={onShare}
              />
            ))}
          </div>
        </section>
      )}
      {offlineGroup.length > 0 && (
        <section className="friends-group">
          <div className="friends-group-hd">
            <span className="friends-group-dot is-offline" aria-hidden="true" />
            <span>离线 ({offlineGroup.length})</span>
          </div>
          <div className="friends-list">
            {offlineGroup.map((friend) => (
              <FriendRow
                key={friend.trainerId}
                friend={friend}
                onChallenge={onChallenge}
                onSpectate={onSpectate}
                onShare={onShare}
              />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

export function FriendRequestsSection({
  requests,
  onRespond,
}: {
  requests: FriendRequestItem[];
  onRespond: (id: string, accept: boolean) => void;
}) {
  if (requests.length === 0) {
    return (
      <EmptyState
        compact
        testId="friend-requests-empty-state"
        icon="users"
        title="暂无待处理的好友申请"
        description="收到其他训练家的好友申请后会显示在这里。"
      />
    );
  }

  return (
    <div className="friends-list">
      {requests.map((req) => (
        <article key={req.id} className="friends-request-row">
          <div className="friends-row-identity">
            <TrainerAvatar attribute={req.avatar} size={40} />
            <div className="friends-row-copy">
              <div className="friends-row-title">
                <b>{req.fromNickname}</b>
                <span className="friends-row-id">{req.fromTrainerId}</span>
              </div>
              <div className="friends-row-deck">{req.note}</div>
            </div>
          </div>
          <div className="friends-request-actions">
            <button
              type="button"
              className="btn btn-y btn-sm"
              onClick={() => onRespond(req.id, true)}
            >
              通过
            </button>
            <button
              type="button"
              className="btn btn-line btn-sm"
              onClick={() => onRespond(req.id, false)}
            >
              忽略
            </button>
          </div>
        </article>
      ))}
    </div>
  );
}
