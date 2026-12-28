import { useState } from "react";
import { CardFace, UiIcon } from "@open-poke-dojo/ui";
import { EmptyState } from "../components/EmptyState";
import {
  ResultTimelineModal,
  type ResultReplayStep,
} from "../components/result/ResultTimelineModal";
import "../components/result/resultScreen.css";
import { useIsMobile } from "../hooks/useViewport";
import { formatReplayTimelineHighlights, useDojoStore } from "../services/dojoStore";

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

function ResultStatsGrid({
  stats,
}: {
  stats: NonNullable<ReturnType<typeof useDojoStore.getState>["lastResult"]>["stats"];
}) {
  const statItems = [
    { label: "累计伤害", value: stats.totalDamage, tone: "is-damage" },
    { label: "击倒次数", value: stats.knockouts, tone: "is-ko" },
    { label: "支援者次数", value: stats.supportersPlayed, tone: "is-supporter" },
    { label: "进化次数", value: stats.evolutions, tone: "is-evo" },
  ] as const;

  return (
    <div className="res-stats res-stats-v2">
      {statItems.map((stat) => (
        <div key={stat.label} className={`res-stat-cell ${stat.tone}`}>
          <b>{stat.value}</b>
          <span>{stat.label}</span>
        </div>
      ))}
    </div>
  );
}

function ResultKeyCardsStage({
  keyCards,
  isMobile,
  onZoom,
}: {
  keyCards: NonNullable<ReturnType<typeof useDojoStore.getState>["lastResultFaces"][number]>[];
  isMobile: boolean;
  onZoom: ReturnType<typeof useDojoStore.getState>["setZoomCard"];
}) {
  if (keyCards.length === 0) return null;
  return (
    <div className="res-mvp-stage">
      <div className="res-mvp-stage-hd">
        <b>
          <UiIcon name="cards" size={15} />
          关键卡牌
        </b>
        <small>点击卡面高清预览</small>
      </div>
      <div
        className={keyCards.length === 3 ? "res-mvp-cards-stage is-fan-3" : "res-mvp-cards-stage"}
        data-testid="result-key-cards"
      >
        {keyCards.map((card) => (
          <div key={card.printId} className="res-mvp-slot">
            <CardFace
              card={card}
              width={isMobile ? 82 : 104}
              density="compact"
              onClick={() => onZoom(card)}
            />
          </div>
        ))}
      </div>
    </div>
  );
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
  const [replayLoading, setReplayLoading] = useState(false);
  const [remoteReplaySteps, setRemoteReplaySteps] = useState<ResultReplayStep[] | null>(null);

  if (!lastResult) {
    return (
      <div className="res-empty-wrap">
        <EmptyState
          icon="swords"
          title="暂无最近对局结算"
          description="完成一局练牌或切磋后，结算统计与关键实卡将展示在这里。"
          actions={[{ label: "返回主页", icon: "home", onClick: () => setRoute("home") }]}
        />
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

  const keyCards = lastResult.keyCardPrintIds
    .map((pid) => lastResultFaces[pid])
    .filter((card): card is NonNullable<typeof card> => Boolean(card))
    .slice(0, 3);

  const openTimeline = async () => {
    setTimelineOpen(true);
    if (remoteReplaySteps !== null) return;
    setReplayLoading(true);
    try {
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
    } finally {
      setReplayLoading(false);
    }
  };

  return (
    <section className={`res-wrap res-screen-v2 ${outcome}`} data-testid="result-screen">
      <div className="res-card res-card-v2">
        <header className="res-hd res-hd-v2">
          <div className="res-hd-title-group">
            <span className={`res-outcome-badge ${outcome}`} aria-hidden="true">
              <UiIcon name={outcome === "win" ? "sparkles" : "swords"} size={18} />
            </span>
            <h1 className={`res-title ${outcome}`} data-testid="result-title">
              {title}
            </h1>
          </div>
          <span className="pill pill-blue">{modePill}</span>
        </header>

        <div className="res-vs res-vs-v2">
          <div className="res-side">
            <b title={seatNames[0]}>{seatNames[0]}</b>
          </div>
          <div className="res-score res-score-v2" data-testid="result-prize-score">
            <small>{isSpectatorResult ? "席位 A · 席位 B" : "奖赏比分"}</small>
            {scoreDisplay}
          </div>
          <div className="res-side r">
            <b title={seatNames[1]}>{seatNames[1]}</b>
          </div>
        </div>

        <ResultStatsGrid stats={lastResult.stats} />
        <ResultKeyCardsStage keyCards={keyCards} isMobile={isMobile} onZoom={setZoomCard} />

        <div className="res-acts res-acts-v2">
          <button
            type="button"
            className="btn btn-ghost"
            onClick={() => {
              clearActiveMatch();
              setRoute("home");
            }}
          >
            返回主页
          </button>
          <button
            type="button"
            className="btn btn-line"
            data-testid="result-timeline-btn"
            aria-expanded={timelineOpen}
            onClick={() => void openTimeline()}
          >
            <UiIcon name="history" size={15} />
            对局复盘
          </button>
          <button
            type="button"
            className="btn btn-y"
            onClick={() => {
              clearActiveMatch();
              setRoute("play");
            }}
          >
            <UiIcon name="swords" size={15} />
            再来一局
          </button>
        </div>
      </div>

      <ResultTimelineModal
        open={timelineOpen}
        loading={replayLoading}
        modePill={modePill}
        seatNames={seatNames}
        scoreDisplay={scoreDisplay}
        remoteSteps={remoteReplaySteps}
        fallbackLogs={lastMatchLogs}
        onClose={() => setTimelineOpen(false)}
      />
    </section>
  );
}
