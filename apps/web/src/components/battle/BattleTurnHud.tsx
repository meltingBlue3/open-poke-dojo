import type { SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import { TrainerAvatar, UiIcon, type AvatarAttribute } from "@open-poke-dojo/ui";
import { getTurnQuotaItems, type BattlePlayerView } from "./battleTypes";

export interface TurnQuotaStripProps {
  selfPlayer: BattlePlayerView;
  view: BattleViewEnvelope["view"];
  seat: SeatId;
  isMyTurn: boolean;
  isMobile: boolean;
}

export function TurnQuotaStrip({
  selfPlayer,
  view,
  seat,
  isMyTurn,
  isMobile,
}: TurnQuotaStripProps) {
  const items = getTurnQuotaItems(selfPlayer, view, seat, isMyTurn, isMobile);
  return (
    <div className="action-strip" data-testid="turn-quota-strip" aria-label="本回合一次性额度">
      {items.map((item) => (
        <span
          key={item.id}
          title={item.title}
          data-testid={`quota-${item.id}`}
          data-quota-status={item.status}
          className={`quota-pill ${item.status}`}
        >
          {item.status === "used" && <UiIcon name="check" size={10} strokeWidth={2.6} />}
          {item.status === "blocked" && <UiIcon name="lock" size={10} strokeWidth={2.4} />}
          <span>{item.label}</span>
        </span>
      ))}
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
              size={isMobile ? 30 : 34}
              attribute={rowSeat === "A" ? accountAvatar : "psychic"}
              activeTurn={currentTurnSeat === rowSeat}
            />
            <div className="seat-info-text">
              <div className="seat-name-row">
                <b>{name}</b>
                <PlayerLockBadge locks={player.locks} side={side} compact />
              </div>
              <small data-testid={isSelf ? undefined : "opp-zone-counts"}>
                手牌 {player.handCount} · 牌库 {player.deck} · {isMobile ? "奖赏" : "剩余奖赏"}
                &nbsp;{player.prizes.filter(Boolean).length}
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
  onSelectSeat,
  onToggleAutoSwitch,
}: SoloMirrorBarProps) {
  const oppSeat: SeatId = seat === "A" ? "B" : "A";
  const seats: { id: SeatId; label: string }[] = [
    { id: "A", label: isMobile ? "席位 A" : `A · ${seatAName}` },
    { id: "B", label: isMobile ? "席位 B" : `B · ${seatBName}` },
  ];

  return (
    <div className="solo-mirror-bar" data-testid="solo-mirror-bar">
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
        <span>{isMobile ? "自动切" : "自动切视角"}</span>
      </label>
    </div>
  );
}
