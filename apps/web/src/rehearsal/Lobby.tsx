import { useCallback, useEffect, useRef, useState } from "react";
import {
  MirrorStartSchema,
  type DeckRecordV2,
  type MirrorStart,
  type PublicCatalog,
} from "@open-poke-dojo/protocol/client";
import { UiIcon } from "@open-poke-dojo/ui";
import { Emblem } from "../components/Brand";
import { type Client, type MatchList, RequestError, message } from "./api";
import { Builder } from "./Builder";
import { choiceKey, keepSelection, sameCatalog } from "./catalog";
import { openMatch } from "./Board";

type Library = {
  catalog?: PublicCatalog;
  decks: DeckRecordV2[];
  ready: DeckRecordV2[];
  matches: MatchList;
};
function outstanding(key: string) {
  const saved = sessionStorage.getItem(key);
  if (!saved) return;
  try {
    return MirrorStartSchema.parse(JSON.parse(saved));
  } catch {
    return;
  }
}
const revision = (d: DeckRecordV2) => ({ deckId: d.id, deckRevision: d.deckRevision });

export function Lobby({
  api,
  trainerId,
  signOut,
}: {
  api: Client;
  trainerId: string;
  signOut: () => void;
}) {
  const key = "opd-rehearsal-start-v2/" + trainerId;
  const [pending, setPending] = useState(() => outstanding(key));
  const [library, setLibrary] = useState<Library>();
  const [error, setError] = useState("");
  const [starting, setStarting] = useState(false);
  const [watchId, setWatchId] = useState("");
  const [spectators, setSpectators] = useState(false);
  const [a, setA] = useState<string>();
  const [b, setB] = useState<string>();
  const revisionId = useRef(0);
  const refresh = useCallback(async () => {
    const ticket = ++revisionId.current;
    try {
      const [matches, decks, catalog] = await Promise.all([
        api.matches(),
        api.decks(),
        api.catalog().catch((e) => {
          if (e instanceof RequestError && e.code === "CATALOG_CLOSED") return undefined;
          throw e;
        }),
      ]);
      if (ticket !== revisionId.current) return;
      // The two reads can straddle activation of a new catalog.
      const ready = catalog ? decks.filter((d) => d.selectable && sameCatalog(d, catalog.ref)) : [];
      setLibrary((prev) => ({
        matches,
        decks,
        ready,
        ...(catalog
          ? {
              catalog:
                prev?.catalog && sameCatalog(prev.catalog.ref, catalog.ref)
                  ? prev.catalog
                  : catalog,
            }
          : {}),
      }));
      setError("");
      setA((last) => keepSelection(last, ready));
      setB((last) => keepSelection(last, ready));
    } catch (e) {
      if (ticket === revisionId.current) setError(message(e));
    }
  }, [api]);
  useEffect(() => {
    void refresh();
    window.addEventListener("focus", refresh);
    return () => {
      revisionId.current++;
      window.removeEventListener("focus", refresh);
    };
  }, [refresh]);
  const { catalog, decks = [], ready = [], matches = [] } = library ?? {};
  const left = ready.find((d) => choiceKey(d) === a),
    right = ready.find((d) => choiceKey(d) === b);
  const submit = async (intent: MirrorStart) => {
    if (starting) return;
    setStarting(true);
    setError("");
    const clear = () => {
      setPending(undefined);
      sessionStorage.removeItem(key);
    };
    try {
      sessionStorage.setItem(key, JSON.stringify(intent));
      setPending(intent);
      const page = await api.start(intent);
      clear();
      openMatch(page.envelope.matchId, "A");
    } catch (e) {
      if (e instanceof RequestError && e.status >= 400 && e.status < 500) clear();
      setError(message(e));
    } finally {
      setStarting(false);
    }
  };
  const picker = (seat: "A" | "B", id: string | undefined, choose: (id: string) => void) => {
    const original = pending?.[seat];
    const value = original
      ? choiceKey({ id: original.deckId, deckRevision: original.deckRevision })
      : (id ?? "");
    return (
      <label className="rh-picker">
        <b>{seat}</b>
        <select
          aria-label={seat + " 席卡组"}
          disabled={!ready.length || starting || !!pending}
          value={value}
          onChange={(e) => choose(e.target.value)}
        >
          {original ? (
            <option value={value}>
              {decks.find((d) => choiceKey(d) === value)?.name ?? "原卡组"} · 修订{" "}
              {original.deckRevision}
            </option>
          ) : (
            <>
              <option value="" disabled>
                {ready.length ? "请选择卡组" : "暂无可用卡组"}
              </option>
              {ready.map((d) => (
                <option key={d.id} value={choiceKey(d)}>
                  {d.name}
                </option>
              ))}
            </>
          )}
        </select>
      </label>
    );
  };
  return (
    <main className="rehearsal">
      <header className="rh-bar rh-top">
        <div className="logo">
          <Emblem />
        </div>
        <h1>Open Poké Dojo</h1>
        <span className="rh-flag">隔离演练</span>
        <span className="rh-id">{trainerId}</span>
        <button aria-label="退出演练" className="btn btn-ghost btn-sm" onClick={signOut}>
          退出
        </button>
      </header>
      <div className="rh-bar rh-caption">
        <h2>标准赛制{catalog && " · 目录 " + catalog.ref.catalogRevision}</h2>
        <button className="btn btn-ghost btn-sm" onClick={() => void refresh()}>
          刷新目录
        </button>
      </div>
      {error && (
        <p role="alert" className="rh-note">
          {error}
        </p>
      )}
      <div className="rh-grid">
        {catalog ? (
          <Builder api={api} catalog={catalog} decks={decks} refresh={refresh} />
        ) : (
          <div className="rh-panel rh-center">
            <UiIcon name="lock" size={34} />
            {library ? "演练目录已关闭，仍可读取已绑定的对局。" : "正在读取目录…"}
          </div>
        )}
        <aside>
          <section className="rh-panel rh-start">
            <h2>
              <UiIcon name="swords" size={24} />
              双边试牌
            </h2>
            {pending && <small>原开局请求 · 目录 {pending.ref.catalogRevision}</small>}
            {picker("A", a, setA)}
            <button
              className="rh-swap"
              disabled={!!pending || starting || a === b}
              aria-label="互换两席卡组"
              onClick={() => {
                setA(b);
                setB(a);
              }}
            >
              <UiIcon name="swap" />
            </button>
            {picker("B", b, setB)}
            <label className="rh-consent">
              <input
                type="checkbox"
                disabled={!!pending || starting}
                checked={pending?.spectators ?? spectators}
                onChange={(e) => setSpectators(e.target.checked)}
              />
              允许凭对局号观战
            </label>
            {pending ? (
              <button
                className="btn btn-y"
                disabled={starting}
                onClick={() => void submit(pending)}
              >
                确认原开局请求
              </button>
            ) : (
              <button
                className="btn btn-y"
                disabled={!left || !right || !catalog || starting}
                onClick={() =>
                  catalog &&
                  left &&
                  right &&
                  void submit({
                    requestId: crypto.randomUUID(),
                    ref: catalog.ref,
                    A: revision(left),
                    B: revision(right),
                    spectators,
                  })
                }
              >
                开始试牌 <UiIcon name="arrow-right" />
              </button>
            )}
            {!pending && !ready.length && catalog && <small>请先保存通过检查的 60 张卡组。</small>}
            {!pending && !!ready.length && (a === "" || b === "") && (
              <small>已选卡组发生变化，请重新确认两席卡组。</small>
            )}
          </section>
          <section className="rh-panel rh-history">
            <h2>
              <UiIcon name="history" size={22} />
              我的对局
            </h2>
            <form
              className="rh-bar"
              onSubmit={(e) => {
                e.preventDefault();
                openMatch(watchId.trim(), "spectator");
              }}
            >
              <input
                placeholder="输入对局号"
                aria-label="观战对局号"
                value={watchId}
                onChange={(e) => setWatchId(e.target.value)}
              />
              <button
                className="btn btn-sm btn-ghost"
                disabled={!/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/u.test(watchId.trim())}
              >
                观战
              </button>
            </form>
            {matches.map(({ matchId, status, createdAt }) => (
              <div className="rh-history-item" key={matchId}>
                <p>{new Date(createdAt).toLocaleString("zh-CN")}</p>
                <input
                  readOnly
                  aria-label="对局号"
                  value={matchId}
                  onFocus={(e) => e.target.select()}
                />
                <button
                  className="btn btn-sm btn-navy"
                  onClick={() => {
                    if (status === "ended") location.hash = "replay/" + matchId;
                    else openMatch(matchId, "A");
                  }}
                >
                  {status === "ended" ? "复盘" : status === "paused_unresolved" ? "已暂停" : "继续"}
                </button>
              </div>
            ))}
          </section>
        </aside>
      </div>
    </main>
  );
}
