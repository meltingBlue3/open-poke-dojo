import { useState } from "react";
import { TrainerAvatar, UiIcon } from "@open-poke-dojo/ui";
import type { AppRoute, DojoStoreState, IncomingDuelInvite } from "../../services/dojoStore";
import { formatLabel, modeLabel } from "../../utils/deckHelpers";

export interface ShellOverlaysProps {
  isMobile: boolean;
  route: AppRoute;
  hasDecks: boolean;
  showFloatingMatchPill: boolean;
  activeMatch: DojoStoreState["activeMatch"];
  pendingMatchRequest: DojoStoreState["pendingMatchRequest"];
  incomingInvite: IncomingDuelInvite | null;
  toastMessage: string | null;
  onReturnToMatch: () => void;
  onAcceptInvite: () => void;
  onDismissInvite: () => void;
  onConfirmReplaceMatch: () => void;
  onCancelReplaceMatch: () => void;
}

function ActiveMatchPill({
  activeMatch,
  isMobile,
  liftForLobbyBar,
  onReturnToMatch,
}: {
  activeMatch: NonNullable<DojoStoreState["activeMatch"]>;
  isMobile: boolean;
  liftForLobbyBar: boolean;
  onReturnToMatch: () => void;
}) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div
      data-testid="active-match-pill"
      className={`shell-match-pill ${isMobile ? "is-mobile" : ""} ${liftForLobbyBar ? "is-above-lobby-bar" : ""}`}
    >
      {expanded && (
        <div className="shell-match-pill-card">
          <div className="shell-match-pill-meta">
            <span>{modeLabel(activeMatch.mode)}</span>
            <span>回合 {Math.max(1, activeMatch.envelope.view.turn)}</span>
          </div>
          <div className="shell-match-pill-vs">
            {activeMatch.seatAName} vs {activeMatch.seatBName}
          </div>
          <div className="shell-match-pill-deck">{activeMatch.deckAName}</div>
          <button
            type="button"
            className="shell-match-pill-return"
            onClick={() => {
              setExpanded(false);
              onReturnToMatch();
            }}
          >
            返回对局
          </button>
        </div>
      )}

      <button
        type="button"
        className="shell-match-pill-toggle"
        aria-expanded={expanded}
        onClick={() => setExpanded((v) => !v)}
      >
        <span className="shell-match-dot opd-active-turn-ring" aria-hidden="true" />
        <span>对局中</span>
        <UiIcon name={expanded ? "chevron-down" : "chevron-up"} size={15} />
      </button>
    </div>
  );
}

function DuelInviteBanner({
  invite,
  onAccept,
  onDismiss,
}: {
  invite: IncomingDuelInvite;
  onAccept: () => void;
  onDismiss: () => void;
}) {
  return (
    <div data-testid="duel-invite-banner" className="shell-duel-invite">
      <div className="shell-duel-invite-head">
        <TrainerAvatar attribute={invite.avatar} size={42} activeTurn />
        <div className="shell-duel-invite-copy">
          <div className="shell-duel-invite-title">{invite.fromNickname} 发起好友切磋</div>
          <div className="shell-duel-invite-sub">
            {formatLabel(invite.format)} · {invite.deckName} · 房号 {invite.roomCode}
          </div>
        </div>
      </div>
      <div className="shell-duel-invite-actions">
        <button type="button" className="shell-duel-accept" onClick={onAccept}>
          接受切磋
        </button>
        <button type="button" className="shell-duel-decline" onClick={onDismiss}>
          拒绝
        </button>
      </div>
    </div>
  );
}

function ReplaceMatchGuardModal({
  activeMatch,
  onReturn,
  onConfirmReplace,
  onCancel,
}: {
  activeMatch: NonNullable<DojoStoreState["activeMatch"]>;
  onReturn: () => void;
  onConfirmReplace: () => void;
  onCancel: () => void;
}) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      data-testid="replace-match-guard-modal"
      className="shell-guard-shade"
    >
      <div className="shell-guard-card">
        <h3>当前已有进行中的对局</h3>
        <p>
          你正在进行「{modeLabel(activeMatch.mode)} · {activeMatch.deckAName} vs{" "}
          {activeMatch.deckBName}」（第 {Math.max(1, activeMatch.envelope.view.turn)}{" "}
          回合）。开启新对局将放弃当前进度。
        </p>
        <div className="shell-guard-actions">
          <button
            type="button"
            data-testid="guard-return-match-btn"
            className="shell-guard-return"
            onClick={() => {
              onCancel();
              onReturn();
            }}
          >
            返回当前对局
          </button>
          <button
            type="button"
            data-testid="guard-confirm-replace-btn"
            className="shell-guard-replace"
            onClick={onConfirmReplace}
          >
            放弃旧局并开启新对局
          </button>
          <button type="button" className="shell-guard-cancel" onClick={onCancel}>
            取消
          </button>
        </div>
      </div>
    </div>
  );
}

export function ShellOverlays({
  isMobile,
  route,
  hasDecks,
  showFloatingMatchPill,
  activeMatch,
  pendingMatchRequest,
  incomingInvite,
  toastMessage,
  onReturnToMatch,
  onAcceptInvite,
  onDismissInvite,
  onConfirmReplaceMatch,
  onCancelReplaceMatch,
}: ShellOverlaysProps) {
  return (
    <>
      {showFloatingMatchPill && activeMatch && (
        <ActiveMatchPill
          activeMatch={activeMatch}
          isMobile={isMobile}
          liftForLobbyBar={isMobile && route === "play" && hasDecks}
          onReturnToMatch={onReturnToMatch}
        />
      )}

      {incomingInvite && (
        <DuelInviteBanner
          invite={incomingInvite}
          onAccept={onAcceptInvite}
          onDismiss={onDismissInvite}
        />
      )}

      {toastMessage && (
        <div role="status" className={`shell-toast ${incomingInvite ? "has-invite" : ""}`}>
          {toastMessage}
        </div>
      )}

      {pendingMatchRequest && activeMatch && (
        <ReplaceMatchGuardModal
          activeMatch={activeMatch}
          onReturn={onReturnToMatch}
          onConfirmReplace={onConfirmReplaceMatch}
          onCancel={onCancelReplaceMatch}
        />
      )}
    </>
  );
}
