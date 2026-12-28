import { useId, useRef, useState } from "react";
import { AnchoredPopover, TrainerAvatar, UiIcon } from "@open-poke-dojo/ui";
import type { FriendRequestItem, IncomingDuelInvite } from "../../services/dojoStore";
import { formatShortLabel } from "../../utils/deckHelpers";

export interface NotificationsButtonProps {
  isMobile: boolean;
  incomingInvite: IncomingDuelInvite | null;
  requests: FriendRequestItem[];
  onDismissInvite: () => void;
  onAcceptInvite: () => void;
  onRespondRequest: (requestId: string, accept: boolean) => void;
}

function NotificationsBody({
  incomingInvite,
  requests,
  onDismissInvite,
  onAcceptInvite,
  onRespondRequest,
}: {
  incomingInvite: IncomingDuelInvite | null;
  requests: FriendRequestItem[];
  onDismissInvite: () => void;
  onAcceptInvite: () => void;
  onRespondRequest: (requestId: string, accept: boolean) => void;
}) {
  if (!incomingInvite && requests.length === 0) {
    return (
      <div className="shell-notice-empty">
        <span className="shell-notice-empty-icon" aria-hidden="true">
          <UiIcon name="check" size={18} />
        </span>
        <strong>暂无新通知</strong>
        <p>好友切磋邀请与好友申请会显示在这里。</p>
      </div>
    );
  }

  return (
    <div className="shell-notice-list">
      {incomingInvite && (
        <div className="shell-notice-item is-invite">
          <div className="shell-notice-item-main">
            <TrainerAvatar attribute={incomingInvite.avatar} size={36} activeTurn />
            <div className="shell-notice-item-copy">
              <div className="shell-notice-item-top">
                <b>{incomingInvite.fromNickname}</b>
                <span className="pill pill-warn">切磋邀请</span>
              </div>
              <span className="shell-notice-item-sub">
                {formatShortLabel(incomingInvite.format)} · {incomingInvite.deckName} · 房号{" "}
                {incomingInvite.roomCode}
              </span>
            </div>
          </div>
          <div className="shell-notice-item-actions">
            <button type="button" className="btn btn-ghost btn-sm" onClick={onDismissInvite}>
              拒绝
            </button>
            <button type="button" className="btn btn-y btn-sm" onClick={onAcceptInvite}>
              接受切磋
            </button>
          </div>
        </div>
      )}

      {requests.map((r) => (
        <div className="shell-notice-item" key={r.id}>
          <div className="shell-notice-item-main">
            <TrainerAvatar attribute={r.avatar} size={34} />
            <div className="shell-notice-item-copy">
              <div className="shell-notice-item-top">
                <b>{r.fromNickname}</b>
                <span className="pill pill-blue">好友申请</span>
              </div>
              <span className="shell-notice-item-sub">
                {r.note ? r.note : `训练家 ${r.fromTrainerId} 请求添加好友`}
              </span>
            </div>
          </div>
          <div className="shell-notice-item-actions">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => onRespondRequest(r.id, false)}
            >
              忽略
            </button>
            <button
              type="button"
              className="btn btn-y btn-sm"
              onClick={() => onRespondRequest(r.id, true)}
            >
              通过
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}

export function NotificationsButton({
  isMobile,
  incomingInvite,
  requests,
  onDismissInvite,
  onAcceptInvite,
  onRespondRequest,
}: NotificationsButtonProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popoverId = useId();
  const totalCount = (incomingInvite ? 1 : 0) + requests.length;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`ico-btn ${open ? "is-open" : ""}`}
        title="通知"
        aria-label="通知"
        aria-expanded={open}
        aria-controls={open ? popoverId : undefined}
        data-testid="shell-notifications-btn"
        onClick={() => setOpen((v) => !v)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 17h16l-2-4V9a6 6 0 0 0-12 0v4zM10 20q2 3 4 0" />
        </svg>
        {totalCount > 0 && <i className="rdot" aria-hidden="true" />}
      </button>

      <AnchoredPopover
        open={open}
        anchorRef={triggerRef}
        onClose={() => setOpen(false)}
        id={popoverId}
        role="dialog"
        ariaLabel="通知"
        data-testid="shell-notifications-popover"
        align={isMobile ? "end" : "start"}
        preferredSide={isMobile ? "bottom" : "top"}
        offset={10}
        viewportPadding={12}
        matchAnchorWidth={false}
        zIndex="var(--z-dropdown)"
        className="shell-notice-popover"
      >
        <div className="shell-notice-head">
          <div className="shell-notice-title-row">
            <h3>通知</h3>
            {totalCount > 0 && <span className="pill pill-blue">{totalCount}</span>}
          </div>
          <button
            type="button"
            className="shell-notice-close"
            aria-label="关闭通知"
            onClick={() => setOpen(false)}
          >
            <UiIcon name="close" size={16} />
          </button>
        </div>

        <div className="shell-notice-body">
          <NotificationsBody
            incomingInvite={incomingInvite}
            requests={requests}
            onDismissInvite={onDismissInvite}
            onAcceptInvite={() => {
              setOpen(false);
              onAcceptInvite();
            }}
            onRespondRequest={onRespondRequest}
          />
        </div>
      </AnchoredPopover>
    </>
  );
}
