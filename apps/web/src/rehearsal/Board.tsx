import { useCallback, useEffect, useRef, useState } from "react";
import type { SeatId } from "@open-poke-dojo/engine";
import type {
  BattleViewEnvelope,
  ClientCommandEnvelope,
  MirrorView,
} from "@open-poke-dojo/protocol/client";
import { CardZoomModal, type CardPresentation } from "@open-poke-dojo/ui";
import { BattleScreen } from "../screens/BattleScreen";
import { PreMatchScreen } from "../screens/PreMatchScreen";
import { BattleSessionContext, type BattleSession } from "../services/battleSession";
import { describeProjectedEvent } from "../utils/events";
import { message, type Client, type Observer, type Replay } from "./api";
import { displayCards } from "./catalog";

export const home = () => {
  location.hash = "";
};
export const openMatch = (id: string, as: Observer) => {
  location.hash = "match/" + id + "/" + as;
};

function label(seat: SeatId) {
  return "训练家 " + seat;
}
function describe(
  catalog: ReturnType<typeof displayCards>,
  ev: BattleViewEnvelope["recentEvents"][number],
) {
  return describeProjectedEvent(
    ev,
    label,
    (id) => catalog[id]?.name ?? "未知印刷",
    (id) =>
      Object.values(catalog)
        .flatMap((c) => c.attacksSummary)
        .find((a) => a.id === id)?.name ?? "招式",
  );
}

function Result({ data }: { data: Replay }) {
  const { winner, prizeScore, stats, timeline } = data.result;
  const catalog = displayCards(data.catalog);
  return (
    <main className="rehearsal rh-result">
      <header className="rh-bar">
        <button className="btn btn-ghost" onClick={home}>
          返回试牌
        </button>
        <span>标准赛制 · 目录 {data.catalog.ref.catalogRevision}</span>
      </header>
      <section className="rh-panel">
        <h1>{winner === "draw" ? "平局" : label(winner) + " 获胜"}</h1>
        <p>
          取得奖赏卡 · A {prizeScore.A} / B {prizeScore.B}
        </p>
        <p>
          总伤害 {stats.totalDamage} · 击倒 {stats.knockouts} · 支援者 {stats.supportersPlayed} ·
          进化 {stats.evolutions}
        </p>
        <h2>公开复盘</h2>
        {timeline.length === 0 && <p>本局没有公开行动。</p>}
        {timeline.map((step, i) => (
          <article key={i}>
            <b>第 {step.turn} 回合</b>
            {step.events.map((e, j) => (
              <p key={j}>{describe(catalog, e)}</p>
            ))}
          </article>
        ))}
      </section>
    </main>
  );
}

export function Board({ api, id, as }: { api: Client; id: string; as: Observer | "replay" }) {
  const [page, setPage] = useState<MirrorView>();
  const [replay, setReplay] = useState<Replay>();
  const [error, setError] = useState<string>();
  const [offline, setOffline] = useState(false);
  const [zoomCard, setZoomCard] = useState<CardPresentation | null>(null);
  const [speed, setSpeed] = useState<"standard" | "fast">("standard");
  const sending = useRef(false);
  const serial = useRef(0);
  const refresh = useCallback(async () => {
    const ticket = ++serial.current;
    try {
      if (as === "replay") {
        const data = await api.replay(id);
        if (ticket === serial.current) setReplay(data);
      } else {
        const next = await api.view(id, as);
        if (ticket !== serial.current) return;
        setPage(next);
      }
      if (ticket === serial.current) setError(undefined);
    } catch (e) {
      if (ticket !== serial.current) return;
      setPage(undefined);
      setZoomCard(null);
      setError(message(e));
    }
  }, [api, id, as]);
  useEffect(() => {
    void refresh();
    const unsubscribe =
      as === "replay"
        ? undefined
        : api.subscribe(
            id,
            as,
            () => {
              setOffline(false);
              void refresh();
            },
            () => setOffline(true),
          );
    return () => {
      serial.current++;
      unsubscribe?.();
    };
  }, [api, as, id, refresh]);

  if (replay) return <Result data={replay} />;
  if (!page)
    return (
      <main className="rehearsal rh-center">
        <p role="status">{error ?? "正在读取对局…"}</p>
        {error && (
          <button className="btn btn-y" onClick={() => void refresh()}>
            重试
          </button>
        )}
        <button className="btn btn-ghost" onClick={home}>
          返回试牌
        </button>
      </main>
    );
  if (page.result) return <Result data={{ catalog: page.catalog, result: page.result }} />;

  const { envelope } = page;
  const spectator = as === "spectator";
  const seat = envelope.observerRole.role === "player" ? envelope.observerRole.seat : "A";
  const catalog = displayCards(page.catalog);
  async function submit(actor: SeatId, command?: ClientCommandEnvelope) {
    if (actor !== as || sending.current || page?.status !== "active") return false;
    sending.current = true;
    let accepted = false;
    try {
      if (command) {
        const ack = await api.submit(actor, command);
        accepted = ack.status === "accepted" || ack.status === "idempotent_replay";
      } else {
        await api.concede(id, actor);
        accepted = true;
      }
    } catch {
      // Read the committed projection before accepting another intention.
    } finally {
      await refresh();
      sending.current = false;
    }
    if (!accepted) setError("操作未确认，请核对当前局面。");
    return accepted;
  }
  const next = () => ({ matchId: id, commandId: crypto.randomUUID() });
  const session: BattleSession = {
    catalog,
    account: {
      avatar: "grass",
      cosmetics: { playmatId: "sunny-meadow", cardBackId: "classic-blue", coinId: "poke-gold" },
      settings: { animationSpeed: speed, dragSensitivity: 1, hoverPreview: true },
    },
    updateSettings: (patch) => {
      if (patch.animationSpeed) setSpeed(patch.animationSpeed);
    },
    activeMatch: {
      activeSeat: seat,
      mode: envelope.mode,
      seatAName: label("A"),
      seatBName: label("B"),
      isSpectator: spectator,
      isRemote: true,
      ended: false,
      envelope,
      otherSeatPending: false,
      aiError: null,
      logs: envelope.recentEvents.map((ev, i) => ({
        id: String(i),
        text: describe(catalog, ev),
        seat: ev.seat,
        turn: page.eventTurns[i]!,
      })),
    },
    matchError: error ?? null,
    pausedReason: page.status === "paused_unresolved" ? "对局已暂停，等待复核。" : null,
    zoomCard,
    setZoomCard,
    setRoute: home,
    exitSpectate: home,
    setActiveSeat: (target) => {
      if (!sending.current && !spectator) openMatch(id, target);
    },
    dispatchBattleAction: (actor, action) =>
      envelope.actionToken
        ? submit(actor, {
            ...next(),
            actionToken: envelope.actionToken,
            payload: { type: "action", action },
          })
        : Promise.resolve(false),
    dispatchBattleDecision: (actor, decision) =>
      envelope.prompt
        ? submit(actor, {
            ...next(),
            expectedPromptGeneration: envelope.prompt.generation,
            payload: { type: "decision", decision },
          })
        : Promise.resolve(false),
    concedeMatch: () => void submit(seat),
  };
  return (
    <BattleSessionContext.Provider value={session}>
      {envelope.view.turn > 0 ? <BattleScreen /> : <PreMatchScreen />}
      {offline && (
        <button className="rh-offline btn btn-navy" onClick={() => void refresh()}>
          连接中断 · 刷新局面
        </button>
      )}
      <CardZoomModal card={zoomCard} onClose={() => setZoomCard(null)} />
    </BattleSessionContext.Provider>
  );
}
