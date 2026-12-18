import { useState } from "react";
import { CARD_CATALOG } from "@open-poke-dojo/cards";
import { CardFace, UiIcon } from "@open-poke-dojo/ui";
import { formatReplayTimelineHighlights, useDojoStore } from "../services/dojoStore";
import { useIsMobile } from "../hooks/useViewport";

export function ResultScreen() {
  const isMobile = useIsMobile();
  const lastResult = useDojoStore((s) => s.lastResult);
  const lastResultRole = useDojoStore((s) => s.lastResultRole);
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

  const isSpectatorResult = lastResultRole === "spectator";
  const title = isSpectatorResult
    ? "观战对局结束"
    : lastResult.winner === "draw"
      ? "平局结束"
      : lastResult.winner === lastResultRole
        ? "切磋胜出"
        : "完成练习对局";

  const scoreDisplay = isSpectatorResult
    ? `席位 A ${lastResult.prizeScore.A} : ${lastResult.prizeScore.B} 席位 B`
    : lastResultRole === "B"
      ? `奖赏比分 ${lastResult.prizeScore.B} : ${lastResult.prizeScore.A}`
      : `奖赏比分 ${lastResult.prizeScore.A} : ${lastResult.prizeScore.B}`;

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
          ),
        );
      }
    }
  };

  return (
    <div
      data-testid="result-screen"
      style={{
        minHeight: "100vh",
        background: "linear-gradient(155deg, #dce9fb 0%, #eef3fc 50%, #d9f3e7 100%)",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: isMobile ? 16 : 32,
      }}
    >
      <div
        style={{
          width: "100%",
          maxWidth: 740,
          backgroundColor: "var(--surface)",
          borderRadius: 24,
          padding: isMobile ? 20 : 30,
          boxShadow: "0 22px 54px rgba(27,42,74,0.14)",
          display: "flex",
          flexDirection: "column",
          gap: 20,
        }}
      >
        <div style={{ textAlign: "center" }}>
          <span
            style={{
              display: "inline-block",
              padding: "4px 12px",
              borderRadius: 999,
              backgroundColor: "var(--surface2)",
              color: "var(--ink2)",
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            本场练牌数据汇总
          </span>
          <h1
            data-testid="result-title"
            style={{ margin: "10px 0 4px", fontSize: isMobile ? 24 : 30, fontWeight: 900 }}
          >
            {title}
          </h1>
          <div
            data-testid="result-prize-score"
            style={{ fontSize: 22, fontWeight: 900, color: "var(--blue)" }}
          >
            {scoreDisplay}
          </div>
        </div>

        {/* 4 Match Stats */}
        <div
          style={{
            display: "grid",
            gridTemplateColumns: isMobile ? "repeat(2, 1fr)" : "repeat(4, 1fr)",
            gap: 10,
          }}
        >
          {[
            { label: "累计伤害", value: lastResult.stats.totalDamage },
            { label: "击倒次数", value: lastResult.stats.knockouts },
            { label: "支援者次数", value: lastResult.stats.supportersPlayed },
            { label: "进化次数", value: lastResult.stats.evolutions },
          ].map((stat) => (
            <div
              key={stat.label}
              style={{
                backgroundColor: "var(--surface2)",
                borderRadius: 14,
                padding: "12px 14px",
                textAlign: "center",
              }}
            >
              <div style={{ fontSize: 12, color: "var(--ink2)", fontWeight: 600 }}>
                {stat.label}
              </div>
              <div style={{ fontSize: 22, fontWeight: 900, marginTop: 4 }}>{stat.value}</div>
            </div>
          ))}
        </div>

        {/* Real Key Cards Observed in Match (0-3 items, never padded) */}
        {lastResult.keyCardPrintIds.length > 0 && (
          <div>
            <div style={{ fontSize: 13.5, fontWeight: 800, marginBottom: 10 }}>本局关键实卡</div>
            <div
              data-testid="result-key-cards"
              style={{
                display: "flex",
                justifyContent: "center",
                gap: isMobile ? 10 : 18,
                overflowX: "auto",
                paddingBottom: 4,
              }}
            >
              {lastResult.keyCardPrintIds.map((pid) => {
                const card = CARD_CATALOG[pid];
                if (!card) return null;
                return (
                  <CardFace
                    key={pid}
                    card={card}
                    width={isMobile ? 96 : 138}
                    density="medium"
                    onClick={() => setZoomCard(card)}
                  />
                );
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

        <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
          <button
            type="button"
            data-testid="result-timeline-btn"
            onClick={() => void toggleTimeline()}
            style={{
              flex: "1 1 140px",
              border: "1.5px solid var(--line)",
              borderRadius: 12,
              padding: "11px 16px",
              backgroundColor: "var(--surface)",
              color: "var(--navy)",
              fontWeight: 800,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              justifyContent: "center",
              gap: 6,
            }}
          >
            <UiIcon name="history" size={16} />
            {timelineOpen ? "收起时间线" : "查看复盘时间线"}
          </button>
          <button
            type="button"
            onClick={() => {
              clearActiveMatch();
              setRoute("play");
            }}
            style={{
              flex: "1 1 140px",
              border: "none",
              borderRadius: 12,
              padding: "11px 16px",
              backgroundColor: "var(--yellow)",
              color: "var(--navy)",
              fontWeight: 900,
              cursor: "pointer",
            }}
          >
            再来一局
          </button>
          <button
            type="button"
            onClick={() => {
              clearActiveMatch();
              setRoute("home");
            }}
            style={{
              flex: "1 1 120px",
              border: "none",
              borderRadius: 12,
              padding: "11px 16px",
              backgroundColor: "var(--navy)",
              color: "#ffffff",
              fontWeight: 800,
              cursor: "pointer",
            }}
          >
            返回主页
          </button>
        </div>
      </div>
    </div>
  );
}
