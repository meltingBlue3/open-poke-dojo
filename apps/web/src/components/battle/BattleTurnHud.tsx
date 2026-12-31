import { useEffect, useState } from "react";
import type { SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import { TrainerAvatar, UiIcon, type AvatarAttribute, type UiIconName } from "@open-poke-dojo/ui";
import { formatClock, type BattleTimerDisplay } from "../../hooks/useBattleTimers";
import { getTurnQuotaItems, type BattlePlayerView } from "./battleTypes";

const QUOTA_BASE_ICON: Record<"attach" | "supporter" | "retreat", UiIconName> = {
  attach: "bolt",
  supporter: "user",
  retreat: "swap",
};

function renderQuotaIcon(
  id: "attach" | "supporter" | "retreat",
  status: "available" | "used" | "blocked" | "inactive",
  size: number,
) {
  if (status === "used") return <UiIcon name="check" size={size} strokeWidth={2.6} />;
  if (status === "blocked") return <UiIcon name="lock" size={size} strokeWidth={2.4} />;
  return <UiIcon name={QUOTA_BASE_ICON[id]} size={size} strokeWidth={2.2} />;
}

export function resolvePlayerAvatarAttribute({
  side,
  rowSeat,
  accountAvatar,
  isSoloMirror,
}: {
  side: "self" | "opp";
  rowSeat: SeatId;
  accountAvatar: AvatarAttribute;
  isSoloMirror: boolean;
}): AvatarAttribute {
  if (isSoloMirror) {
    if (rowSeat === "A") return accountAvatar;
    return accountAvatar === "water" ? "fire" : "water";
  }
  if (side === "self") return accountAvatar;
  return accountAvatar === "psychic" ? "water" : "psychic";
}

export interface BattleTimerPillProps {
  timers: BattleTimerDisplay;
  seat: SeatId;
  oppSeat: SeatId;
  isSpectator: boolean;
  compact?: boolean;
}

export function BattleTimerPill({
  timers,
  seat,
  oppSeat,
  isSpectator,
  compact = false,
}: BattleTimerPillProps) {
  const selfSec = timers[seat];
  const oppSec = timers[oppSeat];
  const selfTicking = timers.tickingSeat === seat;
  const oppTicking = timers.tickingSeat === oppSeat;
  const selfLow = selfSec < 60;
  const oppLow = oppSec < 60;
  const selfLabel = isSpectator ? "A" : "我";
  const oppLabel = isSpectator ? "B" : "敌";

  return (
    <div
      className={`battle-timer-pill ${compact ? "compact" : ""}`.trim()}
      data-testid="battle-timers"
      aria-label="双方对局计时"
    >
      <UiIcon name="clock" size={compact ? 11 : 12} className="timer-clock-ico" />
      <span
        className={`timer-seg ${selfTicking ? "ticking" : ""} ${selfLow ? "low" : ""}`.trim()}
        data-timer-side="self"
        data-ticking={selfTicking ? "true" : "false"}
        data-low={selfLow ? "true" : "false"}
      >
        <em>{selfLabel}</em>
        <b>{formatClock(selfSec)}</b>
      </span>
      <span className="timer-sep" aria-hidden="true">
        /
      </span>
      <span
        className={`timer-seg ${oppTicking ? "ticking" : ""} ${oppLow ? "low" : ""}`.trim()}
        data-timer-side="opp"
        data-ticking={oppTicking ? "true" : "false"}
        data-low={oppLow ? "true" : "false"}
      >
        <em>{oppLabel}</em>
        <b>{formatClock(oppSec)}</b>
      </span>
    </div>
  );
}

export interface TurnQuotaStripProps {
  selfPlayer: BattlePlayerView;
  view: BattleViewEnvelope["view"];
  seat: SeatId;
  isMyTurn: boolean;
  isMobile: boolean;
  isTouchInput?: boolean;
}

export function TurnQuotaStrip({
  selfPlayer,
  view,
  seat,
  isMyTurn,
  isMobile,
  isTouchInput = isMobile,
}: TurnQuotaStripProps) {
  const items = getTurnQuotaItems(selfPlayer, view, seat, isMyTurn, isMobile);
  const [activeTipId, setActiveTipId] = useState<string | null>(null);

  useEffect(() => {
    if (!isTouchInput || !activeTipId) return;
    const timer = window.setTimeout(() => setActiveTipId(null), 2400);
    return () => window.clearTimeout(timer);
  }, [isTouchInput, activeTipId]);

  const activeTipItem =
    isTouchInput && activeTipId ? items.find((i) => i.id === activeTipId) : null;

  return (
    <div className="action-strip" data-testid="turn-quota-strip" aria-label="本回合一次性额度">
      {activeTipItem && (
        <div
          className="mobile-quota-tip"
          data-testid="mobile-quota-tip"
          role="status"
          onClick={() => setActiveTipId(null)}
        >
          {activeTipItem.title}
        </div>
      )}
      {items.map((item) =>
        isTouchInput ? (
          <button
            key={item.id}
            type="button"
            title={item.title}
            aria-label={item.title}
            aria-pressed={activeTipId === item.id}
            data-testid={`quota-${item.id}`}
            data-quota-status={item.status}
            className={`quota-pill ${item.status} ${activeTipId === item.id ? "tip-open" : ""}`.trim()}
            onClick={(e) => {
              e.stopPropagation();
              setActiveTipId((prev) => (prev === item.id ? null : item.id));
            }}
          >
            {renderQuotaIcon(item.id, item.status, 10)}
            <span className="quota-label">{item.label}</span>
          </button>
        ) : (
          <span
            key={item.id}
            title={item.title}
            data-tooltip={item.title}
            data-testid={`quota-${item.id}`}
            data-quota-status={item.status}
            className={`quota-pill ${item.status}`}
          >
            {renderQuotaIcon(item.id, item.status, 11)}
            <span className="quota-label">{item.label}</span>
            {item.status === "available" && <i className="quota-state-dot" aria-hidden="true" />}
          </span>
        ),
      )}
    </div>
  );
}

export function PlayerLockBadge({
  locks,
  side,
  compact = false,
}: {
  locks?: { items: boolean; tools: boolean } | undefined;
  side: "self" | "opp";
  compact?: boolean;
}) {
  if (!locks || (!locks.items && !locks.tools)) return null;
  const both = locks.tools;
  return (
    <span
      className={both ? "player-lock-badge tools" : "player-lock-badge items"}
      data-testid={both ? `lock-badge-tools-${side}` : `lock-badge-items-${side}`}
      title={
        both
          ? "受对手特性限制：无法从手牌使用「物品」与「宝可梦道具」"
          : "受对手招式效果限制：本回合无法从手牌使用「物品」"
      }
    >
      <UiIcon name="lock" size={compact ? 10 : 11} />
      <span>{both ? (compact ? "封物/道" : "封物品+道具") : "封物品"}</span>
    </span>
  );
}

export interface PlayerStatusListProps {
  isMobile: boolean;
  seat: SeatId;
  oppSeat: SeatId;
  selfName: string;
  oppName: string;
  selfPlayer: BattlePlayerView;
  oppPlayer: BattlePlayerView;
  currentTurnSeat: SeatId | null;
  accountAvatar: AvatarAttribute;
  isSoloMirror?: boolean;
}

export function PlayerStatusList({
  isMobile,
  seat,
  oppSeat,
  selfName,
  oppName,
  selfPlayer,
  oppPlayer,
  currentTurnSeat,
  accountAvatar,
  isSoloMirror = false,
}: PlayerStatusListProps) {
  const rows: {
    side: "opp" | "self";
    rowSeat: SeatId;
    name: string;
    player: BattlePlayerView;
  }[] = [
    { side: "opp", rowSeat: oppSeat, name: oppName, player: oppPlayer },
    { side: "self", rowSeat: seat, name: selfName, player: selfPlayer },
  ];

  return (
    <div className="table-players">
      {rows.map(({ side, rowSeat, name, player }) => {
        const isSelf = side === "self";
        return (
          <div key={side} className="seat-info">
            <TrainerAvatar
              size={isMobile ? 30 : 28}
              attribute={resolvePlayerAvatarAttribute({
                side,
                rowSeat,
                accountAvatar,
                isSoloMirror,
              })}
              activeTurn={currentTurnSeat === rowSeat}
            />
            <div className="seat-info-text">
              <div className="seat-name-row">
                <b>{name}</b>
                {isMobile && player.gxUsed && <span className="seat-gx-used">GX 已使用</span>}
                <PlayerLockBadge locks={player.locks} side={side} compact />
              </div>
              <small data-testid={isSelf ? undefined : "opp-zone-counts"}>
                手牌 {player.handCount} · 牌库 {player.deck} · {isMobile ? "奖赏" : "剩余奖赏"}
                &nbsp;{player.prizes.filter(Boolean).length}
                {player.gxUsed && !isMobile ? " · GX 已使用" : ""}
              </small>
            </div>
            {!isMobile && (
              <span className="remaining-prizes">
                {player.prizes.map((has, k) => (
                  <i
                    key={k}
                    style={{
                      background: has ? (isSelf ? "var(--blue)" : "var(--coral)") : "var(--line)",
                    }}
                  />
                ))}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

export interface SoloMirrorBarProps {
  seat: SeatId;
  seatAName: string;
  seatBName: string;
  otherSeatPending: boolean;
  commandPending: boolean;
  autoSwitch: boolean;
  isMobile: boolean;
  compact?: boolean;
  onSelectSeat: (seat: SeatId) => void;
  onToggleAutoSwitch: (next: boolean) => void;
}

export function SoloMirrorBar({
  seat,
  seatAName,
  seatBName,
  otherSeatPending,
  commandPending,
  autoSwitch,
  isMobile,
  compact = false,
  onSelectSeat,
  onToggleAutoSwitch,
}: SoloMirrorBarProps) {
  const oppSeat: SeatId = seat === "A" ? "B" : "A";
  const tight = isMobile || compact;
  const seats: { id: SeatId; label: string }[] = [
    { id: "A", label: tight ? "席位 A" : `A · ${seatAName}` },
    { id: "B", label: tight ? "席位 B" : `B · ${seatBName}` },
  ];

  return (
    <div
      className={`solo-mirror-bar ${compact ? "compact" : ""}`.trim()}
      data-testid="solo-mirror-bar"
    >
      <div className="solo-seat-tabs" role="group" aria-label="双边试牌视角切换">
        {seats.map((item) => {
          const active = item.id === seat;
          const pending = !active && otherSeatPending;
          return (
            <button
              key={item.id}
              type="button"
              className={`solo-seat-tab ${active ? "active" : ""} ${pending ? "pending" : ""}`}
              data-testid={
                item.id === oppSeat ? "battle-seat-switch-btn" : `solo-seat-tab-${item.id}`
              }
              aria-pressed={active}
              disabled={active || commandPending}
              onClick={() => onSelectSeat(item.id)}
            >
              <span>{item.label}</span>
              {pending && <i className="solo-pending-dot" aria-label="待操作" />}
            </button>
          );
        })}
      </div>
      <label className="solo-auto-toggle" title="回合或决策权转移时自动切换至行动方视角">
        <input
          type="checkbox"
          data-testid="solo-auto-switch-toggle"
          checked={autoSwitch}
          onChange={(e) => onToggleAutoSwitch(e.target.checked)}
        />
        <span>{tight ? "自动切" : "自动切视角"}</span>
      </label>
    </div>
  );
}
