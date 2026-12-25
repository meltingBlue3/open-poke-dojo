import { TrainerAvatar } from "@open-poke-dojo/ui";
import { formatClock } from "../../hooks/useBattleTimers";
import type { PreMatchModel } from "./usePreMatchState";

export function PreMatchHeader({ model }: { model: PreMatchModel }) {
  const {
    account,
    activeMatch,
    setRoute,
    setActiveSeat,
    exitSpectate,
    isSpectator,
    seat,
    prompt,
    timers,
    oppSeat,
    selfName,
    oppName,
  } = model;
  return (
    <header className="pm-top">
      {isSpectator ? (
        <button
          className="btn btn-line btn-sm"
          data-testid="exit-spectate-btn"
          onClick={exitSpectate}
        >
          退出观战
        </button>
      ) : (
        <button
          className="btn btn-line btn-sm"
          aria-label="暂离回到主页"
          onClick={() => setRoute("home")}
        >
          ← 暂离
        </button>
      )}
      <div className="pm-vs">
        <span className="pm-n">
          <TrainerAvatar attribute={account.avatar} size={22} />
          {selfName}
        </span>
        <span className="sep">VS</span>
        <span className="pm-n">
          <TrainerAvatar attribute="water" size={22} />
          {oppName}
        </span>
      </div>
      {timers && !isSpectator && activeMatch.mode === "solo_mirror" ? (
        <button
          className="pill pill-dark"
          data-testid={`prematch-seat-${oppSeat}`}
          onClick={() => setActiveSeat(oppSeat)}
        >
          {formatClock(timers[seat])} · 切至 {oppSeat}
        </button>
      ) : timers ? (
        <span className="pill pill-dark" data-testid="battle-timers">
          {formatClock(timers.A)} · {formatClock(timers.B)}
        </span>
      ) : !isSpectator && activeMatch.mode === "solo_mirror" ? (
        <div className="seat-controls">
          {(["A", "B"] as const).map((s) => (
            <button
              key={s}
              className={`pill ${seat === s ? "pill-dark" : "pill-blue"}`}
              data-testid={`prematch-seat-${s}`}
              onClick={() => setActiveSeat(s)}
            >
              {s}
              {(s === seat ? Boolean(prompt) : activeMatch.otherSeatPending) ? " ·" : ""}
            </button>
          ))}
        </div>
      ) : (
        <span className="pill pill-dark">赛前准备</span>
      )}
    </header>
  );
}
