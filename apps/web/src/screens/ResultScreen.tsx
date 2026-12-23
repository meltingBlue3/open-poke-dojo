import { useState } from "react";
import { CardFace } from "@open-poke-dojo/ui";
import { formatReplayTimelineHighlights, useDojoStore } from "../services/dojoStore";
import { useIsMobile } from "../hooks/useViewport";

export function resolveResultPresentation(params: {
  lastResult: NonNullable<ReturnType<typeof useDojoStore.getState>["lastResult"]>;
  lastResultRole: ReturnType<typeof useDojoStore.getState>["lastResultRole"];
  lastResultMeta: ReturnType<typeof useDojoStore.getState>["lastResultMeta"];
  activeMatch: ReturnType<typeof useDojoStore.getState>["activeMatch"];
}) {
  const { lastResult, lastResultRole, lastResultMeta, activeMatch } = params;
  const isSpectatorResult = lastResultRole === "spectator";
  const resultMeta = lastResultMeta?.matchId === lastResult.matchId ? lastResultMeta : null;
  const activeMeta = activeMatch?.matchId === lastResult.matchId ? activeMatch : null;
  const isSoloMirror =
    !isSpectatorResult &&
    (resultMeta ? resultMeta.mode === "solo_mirror" : activeMeta?.mode === "solo_mirror");
  const deckAName = resultMeta?.deckAName ?? activeMeta?.deckAName ?? "席位 A";
  const deckBName = resultMeta?.deckBName ?? activeMeta?.deckBName ?? "席位 B";

  const title = isSpectatorResult
    ? "观战对局结束"
    : isSoloMirror
      ? lastResult.winner === "draw"
        ? "双边试牌平局"
        : `${lastResult.winner === "A" ? deckAName : deckBName} 胜出`
      : lastResult.winner === "draw"
        ? "平局结束"
        : lastResult.winner === lastResultRole
          ? "切磋胜出"
          : "完成练习对局";

  const { A, B } = lastResult.prizeScore;
  const scoreDisplay = !isSoloMirror && lastResultRole === "B" ? `${B} - ${A}` : `${A} - ${B}`;
  const outcome: "win" | "loss" = isSoloMirror
    ? "win"
    : lastResult.winner === lastResultRole
      ? "win"
      : "loss";
  const seatNames: [string, string] = isSoloMirror
    ? [`A · ${deckAName}`, `B · ${deckBName}`]
    : resultMeta
      ? [resultMeta.seatAName, resultMeta.seatBName]
      : activeMeta
        ? [activeMeta.seatAName, activeMeta.seatBName]
        : ["席位 A", "席位 B"];
  if (!isSoloMirror && lastResultRole === "B") seatNames.reverse();
  const modePill = isSpectatorResult ? "观战" : isSoloMirror ? "双边试牌" : "对局结算";

  return {
    isSpectatorResult,
    isSoloMirror,
    deckAName,
    deckBName,
    title,
    scoreDisplay,
    outcome,
    seatNames,
    modePill,
  };
}

export function ResultScreen() {
  const isMobile = useIsMobile();
  const match = useDojoStore((s) => s.activeMatch);
  const lastResultFaces = useDojoStore((s) => s.lastResultFaces);
  const lastResult = useDojoStore((s) => s.lastResult);
  const lastResultRole = useDojoStore((s) => s.lastResultRole);
  const lastResultMeta = useDojoStore((s) => s.lastResultMeta);
  const lastMatchLogs = useDojoStore((s) => s.lastMatchLogs);
  const fetchMatchReplay = useDojoStore((s) => s.fetchMatchReplay);
  const setRoute = useDojoStore((s) => s.setRoute);
  const clearActiveMatch = useDojoStore((s) => s.clearActiveMatch);
  const setZoomCard = useDojoStore((s) => s.setZoomCard);

  const [timelineOpen, setTimelineOpen] = useState(false);
  const [remoteReplaySteps, setRemoteReplaySteps] = useState<
    { turn: number; actor: string; summary: string }[] | null
  >(null);

  if (!lastResult) {
    return (
      <div style={{ padding: 32, textAlign: "center" }}>
        <p>暂无最近对局结算。</p>
        <button type="button" onClick={() => setRoute("home")}>
          返回主页
        </button>
      </div>
    );
  }

  const {
    isSpectatorResult,
    deckAName,
    deckBName,
    title,
    scoreDisplay,
    outcome,
    seatNames,
    modePill,
  } = resolveResultPresentation({
    lastResult,
    lastResultRole,
    lastResultMeta,
    activeMatch: match,
  });

  const toggleTimeline = async () => {
    const next = !timelineOpen;
    setTimelineOpen(next);
    if (next && remoteReplaySteps === null) {
      const replay = await fetchMatchReplay(lastResult.matchId);
      if (replay) {
        setRemoteReplaySteps(
          formatReplayTimelineHighlights(
            replay.timeline,
            replay.matchMeta.seatAName,
            replay.matchMeta.seatBName,
            replay.faces,
            {
              mode: replay.matchMeta.mode,
              deckAName: replay.matchMeta.seatADeckName ?? deckAName,
              deckBName: replay.matchMeta.seatBDeckName ?? deckBName,
            },
          ),
        );
      }
    }
  };
  return (
    <section className={`res-wrap ${outcome}`} data-testid="result-screen">
      <div className="res-card">
        <header className="res-hd">
          <h1 className={`res-title ${outcome}`} data-testid="result-title">
            {title}
          </h1>
          <span className="pill pill-blue">{modePill}</span>
        </header>
        <div className="res-vs">
          <div className="res-side">
            <b>{seatNames[0]}</b>
          </div>
          <div className="res-score" data-testid="result-prize-score">
            <small>{isSpectatorResult ? "席位 A · 席位 B" : "奖赏比分"}</small>
            {scoreDisplay}
          </div>
          <div className="res-side r">
            <b>{seatNames[1]}</b>
          </div>
        </div>
        <div className="res-stats">
          {[
            { label: "累计伤害", value: lastResult.stats.totalDamage },
            { label: "击倒次数", value: lastResult.stats.knockouts },
            { label: "支援者次数", value: lastResult.stats.supportersPlayed },
            { label: "进化次数", value: lastResult.stats.evolutions },
          ].map((stat) => (
            <div key={stat.label}>
              <b>{stat.value}</b>
              <span>{stat.label}</span>
            </div>
          ))}
        </div>
        {lastResult.keyCardPrintIds.length > 0 && (
          <div className="res-mvp">
            <b>关键卡牌</b>
            <div className="res-mvp-cards" data-testid="result-key-cards">
              {lastResult.keyCardPrintIds.map((pid) => {
                const card = lastResultFaces[pid];
                return card ? (
                  <CardFace
                    key={pid}
                    card={card}
                    width={isMobile ? 50 : 54}
                    density="micro"
                    onClick={() => setZoomCard(card)}
                  />
                ) : null;
              })}
            </div>
          </div>
        )}
        {/* Turn Timeline Preview */}
        {timelineOpen && (
          <div
            data-testid="result-timeline-panel"
            style={{
              backgroundColor: "var(--surface2)",
              borderRadius: 16,
              padding: 14,
              maxHeight: 220,
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: 6,
            }}
          >
            {remoteReplaySteps && remoteReplaySteps.length > 0 ? (
              remoteReplaySteps.map((step, idx) => (
                <div key={`rr-${idx}`} style={{ fontSize: 12.5, color: "var(--navy)" }}>
                  <strong style={{ color: "var(--blue)", marginRight: 6 }}>T{step.turn}</strong>
                  {step.summary}
                </div>
              ))
            ) : lastMatchLogs.length > 0 ? (
              lastMatchLogs.map((log) => (
                <div key={log.id} style={{ fontSize: 12.5, color: "var(--navy)" }}>
                  <strong style={{ color: "var(--blue)", marginRight: 6 }}>T{log.turn}</strong>
                  {log.text}
                </div>
              ))
            ) : (
              <div style={{ fontSize: 12.5, color: "var(--ink2)" }}>暂无公开复盘事件。</div>
            )}
          </div>
        )}

        <div className="res-acts">
          <button
            className="btn btn-ghost"
            onClick={() => {
              clearActiveMatch();
              setRoute("home");
            }}
          >
            返回主页
          </button>
          <button
            className="btn btn-line"
            data-testid="result-timeline-btn"
            onClick={toggleTimeline}
          >
            {timelineOpen ? "收起时间线" : "对局复盘"}
          </button>
          <button
            className="btn btn-y"
            onClick={() => {
              clearActiveMatch();
              setRoute("play");
            }}
          >
            再来一局
          </button>
        </div>
      </div>
    </section>
  );
}
