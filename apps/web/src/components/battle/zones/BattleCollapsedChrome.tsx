import type { ReactNode } from "react";
import type { SeatId } from "@open-poke-dojo/engine";
import {
  TrainerAvatar,
  UiIcon,
  type AvatarAttribute,
  type CardPresentation,
} from "@open-poke-dojo/ui";
import type { BattleTimerDisplay } from "../../../hooks/useBattleTimers";
import type { BattleLogEntry } from "../../../services/matchView";
import type { BattleCatalog } from "../../../utils/battleHud";
import { BattleLogSection } from "../BattleInspectorPanel";
import { BattleTimerPill, PlayerLockBadge, resolvePlayerAvatarAttribute } from "../BattleTurnHud";
import type { BattlePlayerView } from "../battleTypes";
import styles from "./collapsedChrome.module.css";

type CollapsedChromeProps = {
  isSpectator: boolean;
  isSoloMirror: boolean;
  seat: SeatId;
  oppSeat: SeatId;
  selfName: string;
  oppName: string;
  selfPlayer: BattlePlayerView;
  oppPlayer: BattlePlayerView;
  currentTurnSeat: SeatId | null;
  accountAvatar: AvatarAttribute;
  timers: BattleTimerDisplay | null;
  soloBar: ReactNode;
  quotaStrip: ReactNode;
  floatingLogOpen: boolean;
  logs: readonly BattleLogEntry[];
  logFilter: string;
  catalog: BattleCatalog;
  onExpandSidebar: () => void;
  canExpandSidebar?: boolean;
  onOpenDetailSheet?: (() => void) | undefined;
  onToggleFloatingLog: () => void;
  onCloseFloatingLog: () => void;
  onOpenSettings: () => void;
  onLeaveBattle: () => void;
  onRequestConcede: () => void;
  onChangeLogFilter: (next: string) => void;
  onZoomCard: (card: CardPresentation) => void;
};

function CollapsedPlayerHud(props: CollapsedChromeProps) {
  const {
    isSpectator,
    isSoloMirror,
    seat,
    oppSeat,
    selfName,
    oppName,
    selfPlayer,
    oppPlayer,
    currentTurnSeat,
    accountAvatar,
    timers,
    soloBar,
  } = props;
  const playerChips: {
    side: "opp" | "self";
    rowSeat: SeatId;
    name: string;
    player: BattlePlayerView;
  }[] = [
    { side: "opp", rowSeat: oppSeat, name: oppName, player: oppPlayer },
    { side: "self", rowSeat: seat, name: selfName, player: selfPlayer },
  ];
  return (
    <div className={`collapsed-match-hud ${styles.hud}`} data-testid="collapsed-match-hud">
      {timers && (
        <BattleTimerPill
          timers={timers}
          seat={seat}
          oppSeat={oppSeat}
          isSpectator={isSpectator}
          compact
        />
      )}
      <div className="collapsed-players">
        {playerChips.map(({ side, rowSeat, name, player }) => {
          const isSelf = side === "self";
          const prizeCount = player.prizes.filter(Boolean).length;
          return (
            <div
              key={side}
              className={`collapsed-player-chip ${styles.chip} ${currentTurnSeat === rowSeat ? "active" : ""}`.trim()}
            >
              <span className={styles.avatar}>
                <TrainerAvatar
                  size={22}
                  attribute={resolvePlayerAvatarAttribute({
                    side,
                    rowSeat,
                    accountAvatar,
                    isSoloMirror,
                  })}
                  activeTurn={currentTurnSeat === rowSeat}
                />
              </span>
              <div className="collapsed-player-meta">
                <div className={`collapsed-player-name-row ${styles.nameRow}`}>
                  <b>{name}</b>
                  {player.gxUsed && <span className="seat-gx-used">GX 已用</span>}
                  <PlayerLockBadge locks={player.locks} side={side} compact />
                </div>
                <small data-testid={isSelf ? undefined : "opp-zone-counts"}>
                  手牌 {player.handCount} · 奖赏 {prizeCount}
                </small>
              </div>
            </div>
          );
        })}
      </div>
      {soloBar && <div className="collapsed-solo-wrap">{soloBar}</div>}
    </div>
  );
}

function CollapsedBattleDock(props: CollapsedChromeProps) {
  const {
    isSpectator,
    floatingLogOpen,
    onExpandSidebar,
    canExpandSidebar = true,
    onOpenDetailSheet,
    onToggleFloatingLog,
    onOpenSettings,
    onLeaveBattle,
    onRequestConcede,
  } = props;
  return (
    <div className={`collapsed-battle-dock ${styles.dock}`} data-testid="collapsed-battle-dock">
      {canExpandSidebar ? (
        <button
          type="button"
          className="collapsed-dock-btn"
          data-testid="expand-sidebar-btn"
          title="展开侧边栏"
          aria-label="展开侧边栏"
          onClick={onExpandSidebar}
        >
          <UiIcon name="panel-right-open" size={16} />
        </button>
      ) : (
        onOpenDetailSheet && (
          <button
            type="button"
            className="collapsed-dock-btn"
            data-testid="collapsed-detail-btn"
            title={isSpectator ? "牌面详情与日志" : "卡面详情与日志"}
            aria-label={isSpectator ? "牌面详情" : "卡面详情"}
            onClick={onOpenDetailSheet}
          >
            <UiIcon name="eye" size={16} />
          </button>
        )
      )}
      <button
        type="button"
        className={`collapsed-dock-btn ${floatingLogOpen ? "active" : ""}`.trim()}
        data-testid="collapsed-log-btn"
        title="对局日志"
        aria-label="对局日志"
        aria-pressed={floatingLogOpen}
        onClick={onToggleFloatingLog}
      >
        <UiIcon name="log" size={16} />
      </button>
      <button
        type="button"
        className="collapsed-dock-btn"
        data-testid="collapsed-settings-btn"
        title="对战设置"
        aria-label="对战设置"
        onClick={onOpenSettings}
      >
        <UiIcon name="settings" size={16} />
      </button>
      {!isSpectator && (
        <button
          type="button"
          className="collapsed-dock-btn"
          data-testid="battle-leave-btn"
          title="暂离对局"
          aria-label="暂离"
          onClick={onLeaveBattle}
        >
          <UiIcon name="log-out" size={16} />
        </button>
      )}
      {!isSpectator && (
        <button
          type="button"
          className="collapsed-dock-btn danger"
          data-testid="concede-btn"
          title="投降"
          aria-label="投降"
          onClick={onRequestConcede}
        >
          <UiIcon name="flag" size={16} />
        </button>
      )}
    </div>
  );
}

export function BattleCollapsedChrome(props: CollapsedChromeProps) {
  const {
    quotaStrip,
    floatingLogOpen,
    logs,
    logFilter,
    catalog,
    onCloseFloatingLog,
    onChangeLogFilter,
    onZoomCard,
  } = props;
  return (
    <>
      <CollapsedPlayerHud {...props} />
      <CollapsedBattleDock {...props} />
      {/* Bottom-Left Compact Turn Quota Strip (Pure Arena Mode) */}
      <div className={`collapsed-quota-wrap ${styles.quota}`} data-testid="collapsed-quota-strip">
        {quotaStrip}
      </div>

      {/* Non-Blocking Floating Battle Log Window */}
      {floatingLogOpen && (
        <section
          className="floating-log-window"
          data-testid="floating-log-window"
          aria-label="对局日志"
        >
          <header className="floating-log-hd">
            <h3>对局日志</h3>
            <button
              type="button"
              className="floating-log-close"
              data-testid="close-floating-log-btn"
              aria-label="关闭对局日志"
              onClick={onCloseFloatingLog}
            >
              <UiIcon name="close" size={14} />
            </button>
          </header>
          <div className="floating-log-body table-log">
            <BattleLogSection
              logs={logs}
              filter={logFilter}
              catalog={catalog}
              onChangeFilter={onChangeLogFilter}
              onZoomCard={onZoomCard}
            />
          </div>
        </section>
      )}
    </>
  );
}
