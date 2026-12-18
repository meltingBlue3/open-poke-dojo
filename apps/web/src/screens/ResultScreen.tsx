import { useState } from "react";
import { CARD_CATALOG } from "@open-poke-dojo/cards";
import { CardFace, UiIcon } from "@open-poke-dojo/ui";
import { useDojoStore } from "../services/dojoStore";
import { useIsMobile } from "../hooks/useViewport";

export function ResultScreen() {
  const isMobile = useIsMobile();
  const lastResult = useDojoStore((s) => s.lastResult);
  const lastMatchLogs = useDojoStore((s) => s.lastMatchLogs);
  const setRoute = useDojoStore((s) => s.setRoute);
  const clearActiveMatch = useDojoStore((s) => s.clearActiveMatch);
  const setZoomCard = useDojoStore((s) => s.setZoomCard);

  const [timelineOpen, setTimelineOpen] = useState(false);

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

  const title =
    lastResult.winner === "A"
      ? "切磋胜出"
      : lastResult.winner === "B"
        ? "完成练习对局"
        : "平局结束";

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
            奖赏比分 {lastResult.prizeScore.A} : {lastResult.prizeScore.B}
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
            {lastMatchLogs.map((log) => (
              <div key={log.id} style={{ fontSize: 12.5, color: "var(--navy)" }}>
                <strong style={{ color: "var(--blue)", marginRight: 6 }}>T{log.turn}</strong>
                {log.text}
              </div>
            ))}
          </div>
        )}

        <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
          <button
            type="button"
            onClick={() => setTimelineOpen((v) => !v)}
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
