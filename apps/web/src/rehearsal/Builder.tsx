import { useEffect, useMemo, useState } from "react";
import { drawNextTestCard, type DeckCardEntry } from "@open-poke-dojo/cards/client";
import {
  encodeDeckShare,
  type CatalogRef,
  type DeckCheck,
  type DeckRecordV2,
  type PublicCatalog,
} from "@open-poke-dojo/protocol/client";
import {
  CardBackSvg,
  CardFace,
  CardZoomModal,
  UiIcon,
  type CardPresentation,
} from "@open-poke-dojo/ui";
import { type Client, message } from "./api";
import { displayCards, drawHand, sameCatalog } from "./catalog";

interface Draft {
  original?: DeckRecordV2;
  origin: CatalogRef;
  name: string;
  cards: DeckCardEntry[];
}
const reasons = {
  UNKNOWN_PRINT: "当前目录未收录",
  GROUP_LIMIT: "超过构筑张数上限",
  DECK_INVALID: "须有 60 张牌并包含基础宝可梦",
  FORMAT_NOT_ALLOWED: "不符合当前赛制",
  UNSUPPORTED_PRINT: "当前不可使用",
};

function PracticeHand({
  catalog,
  cards,
  zoom,
}: {
  catalog: PublicCatalog;
  cards: DeckCardEntry[];
  zoom: (card: CardPresentation) => void;
}) {
  const [sample, setSample] = useState(() => drawHand(catalog, cards));
  const [reveal, setReveal] = useState(false);
  const faces = displayCards(catalog);
  const show = (id: number, i: number) => (
    <CardFace
      key={i}
      card={faces[id]!}
      width="100%"
      density="compact"
      onClick={() => zoom(faces[id]!)}
    />
  );
  return (
    <section className="rh-practice">
      <div className="rh-bar">
        <h3>{sample.isMulligan ? "需要重抽" : "可开始布阵"}</h3>
        <button
          className="btn btn-sm btn-ghost"
          onClick={() => {
            setSample(drawHand(catalog, cards));
            setReveal(false);
          }}
        >
          重新试抽
        </button>
        <button
          className="btn btn-sm btn-navy"
          disabled={!sample.remainingDeck.length}
          onClick={() => setSample(drawNextTestCard(sample))}
        >
          抽 1 张
        </button>
      </div>
      <div className="rh-spread" data-testid="practice-hand">
        {sample.hand.map(show)}
      </div>
      <button className="btn btn-sm btn-ghost" onClick={() => setReveal(!reveal)}>
        <UiIcon name={reveal ? "eye-off" : "eye"} />
        {reveal ? "盖上" : "查看"}奖赏卡
      </button>
      <div className="rh-spread" data-testid="practice-prizes">
        {sample.prizes.map((p, i) =>
          reveal ? show(p, i) : <CardBackSvg key={i} backId="classic-blue" width="100%" />,
        )}
      </div>
    </section>
  );
}

export function Builder({
  api,
  catalog,
  decks,
  refresh,
}: {
  api: Client;
  catalog: PublicCatalog;
  decks: DeckRecordV2[];
  refresh: () => void;
}) {
  const { ref } = catalog;
  const faces = useMemo(() => displayCards(catalog), [catalog]);
  const empty = (): Draft => ({ origin: ref, name: "新卡组", cards: [] });
  const [draft, setDraft] = useState(empty);
  const { cards, name, original, origin } = draft;
  const [check, setCheck] = useState<DeckCheck>();
  const [checkError, setCheckError] = useState("");
  const [attempt, setAttempt] = useState(0);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [panel, setPanel] = useState<"import" | "share" | "practice" | "delete">();
  const [code, setCode] = useState("");
  const [zoom, setZoom] = useState<CardPresentation | null>(null);
  const total = cards.reduce((n, c) => n + c.count, 0);
  const changed = !sameCatalog(origin, ref);
  const foreign = origin.catalogNamespace !== ref.catalogNamespace;
  const missing = cards.filter((row) => !faces[row.printId]);
  useEffect(() => {
    setCheck(undefined);
    setCheckError("");
    setZoom(null);
    setPanel(undefined);
    if (foreign) return;
    let active = true;
    void api.check({ ...ref, cards }).then(
      (result) => {
        if (active) setCheck(result);
      },
      (error) => {
        if (active) setCheckError(message(error));
      },
    );
    return () => {
      active = false;
    };
  }, [api, cards, ref, foreign, attempt]);

  function open(d: Draft) {
    setDraft(d);
    setPanel(undefined);
    setNotice("");
  }
  function count(printId: number, value: number) {
    if (!Number.isInteger(value) || value < 0 || value > 60) return;
    const prev = cards.find((c) => c.printId === printId);
    if (total - (prev?.count ?? 0) + value > 60) return;
    const next =
      value === 0
        ? cards.filter((c) => c.printId !== printId)
        : prev
          ? cards.map((c) => (c.printId === printId ? { printId, count: value } : c))
          : [...cards, { printId, count: value }];
    setCheck(undefined);
    open({ ...draft, cards: next });
  }
  async function run(operation: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    setNotice("");
    try {
      await operation();
    } catch (e) {
      setNotice(message(e));
    } finally {
      setBusy(false);
    }
  }
  const save = () =>
    run(async () => {
      const deck = await api.save({ ...ref, name, cards }, original);
      open({ original: deck, origin: deck, name: deck.name, cards: deck.cards });
      setNotice("已保存「" + deck.name + "」");
      refresh();
    });
  const importCode = () =>
    run(async () => {
      const { source } = await api.importShare(ref, code);
      open({ origin: source, name: "导入卡组", cards: source.cards });
      setNotice("已按目录 " + ref.catalogRevision + " 复验，确认后可另存为卡组。");
    });
  const cardCount = (p: number) => cards.find((row) => row.printId === p)?.count ?? 0;
  return (
    <section className="rh-panel rh-builder" aria-label="构筑器">
      <div className="rh-bar">
        <h2>我的卡组</h2>
        <button className="btn btn-sm btn-ghost" disabled={busy} onClick={() => open(empty())}>
          <UiIcon name="plus" />
          新建
        </button>
        <button
          className="btn btn-sm btn-ghost"
          disabled={busy}
          onClick={() => {
            setCode("");
            setNotice("");
            setPanel("import");
          }}
        >
          <UiIcon name="import" />
          导入
        </button>
      </div>
      {decks.length > 0 && (
        <div className="rh-decks">
          {decks.map((deck) => (
            <button
              key={deck.id}
              disabled={busy || deck.catalogNamespace !== ref.catalogNamespace}
              aria-pressed={deck.id === original?.id}
              onClick={() =>
                open({ original: deck, origin: deck, name: deck.name, cards: deck.cards })
              }
            >
              {deck.name}
              {!sameCatalog(deck, ref) && " · 待复验"}
            </button>
          ))}
        </div>
      )}
      {panel === "import" && (
        <div className="rh-code">
          <textarea
            aria-label="导入分享码"
            value={code}
            maxLength={4096}
            placeholder="粘贴 OPD2- 分享码"
            onChange={(e) => setCode(e.target.value)}
          />
          <button className="btn btn-navy" disabled={!code.trim() || busy} onClick={importCode}>
            检查并导入
          </button>
        </div>
      )}
      {notice && (
        <p role="status" className="rh-note">
          {notice}
        </p>
      )}
      {foreign ? (
        <p role="alert">来源已变更，请新建卡组。</p>
      ) : (
        <>
          <fieldset disabled={busy}>
            <div className="rh-title">
              <input
                aria-label="卡组名称"
                maxLength={64}
                value={name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
              <b>{total} / 60</b>
              {original && (
                <button aria-label="删除卡组" onClick={() => setPanel("delete")}>
                  <UiIcon name="trash" />
                </button>
              )}
            </div>
            {changed && (
              <p className="rh-note">
                来源目录 {origin.catalogRevision} · 正在使用目录 {ref.catalogRevision}{" "}
                复验。原卡组将在确认保存后更新。
              </p>
            )}
            <div className="rh-cards">
              {catalog.cards.map((card) => {
                const { printId: id, name: title } = card;
                const qty = cardCount(id);
                return (
                  <div key={id} className="rh-print">
                    <CardFace
                      card={faces[id]!}
                      density="medium"
                      width="100%"
                      onClick={() => setZoom(faces[id]!)}
                    />
                    <div className="rh-step">
                      <button
                        aria-label={"减少" + title}
                        onClick={() => count(id, qty - 1)}
                        disabled={!qty}
                      >
                        <UiIcon name="minus" />
                      </button>
                      <input
                        aria-label={title + "张数"}
                        type="number"
                        min="0"
                        max="60"
                        inputMode="numeric"
                        placeholder="0"
                        value={qty || ""}
                        onChange={(e) => count(id, Number(e.target.value))}
                      />
                      <button
                        aria-label={"增加" + title}
                        onClick={() => count(id, qty + 1)}
                        disabled={!card.available || total >= 60}
                      >
                        <UiIcon name="plus" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            {missing.map(({ printId, count: n }) => (
              <button className="btn btn-line" key={printId} onClick={() => count(printId, 0)}>
                移除未收录印刷 #{printId} × {n}
              </button>
            ))}
            <div className="rh-validation" role="status">
              {checkError ? (
                <>
                  <span>{checkError}</span>
                  <button className="btn btn-sm btn-ghost" onClick={() => setAttempt((n) => n + 1)}>
                    重新检查
                  </button>
                </>
              ) : !check ? (
                "正在检查卡组…"
              ) : check.legal ? (
                <span>
                  <UiIcon name="check" />
                  构筑通过
                </span>
              ) : (
                check.issues.map((issue, i) => (
                  <span key={i}>
                    {issue.line ? "第 " + issue.line + " 行 · " : ""}
                    {issue.printId
                      ? (faces[issue.printId]?.name ?? "#" + issue.printId) + " · "
                      : ""}
                    {reasons[issue.code]}
                  </span>
                ))
              )}
            </div>
            <div className="rh-actions">
              <button
                className="btn btn-navy"
                disabled={!check || !name.trim() || !!missing.length}
                onClick={save}
              >
                {changed ? "按新目录保存" : check?.legal ? "保存卡组" : "保存草稿"}
              </button>
              <button
                className="btn btn-ghost"
                disabled={!check?.legal}
                onClick={() => setPanel(panel === "practice" ? undefined : "practice")}
              >
                <UiIcon name="shuffle" />
                试抽
              </button>
              <button
                className="btn btn-ghost"
                disabled={!cards.length || !!missing.length || changed}
                onClick={() => {
                  setCode(encodeDeckShare({ ...ref, cards }));
                  setPanel("share");
                }}
              >
                <UiIcon name="share" />
                分享
              </button>
            </div>
          </fieldset>
          {panel === "delete" && original && (
            <div className="rh-bar">
              <span>删除「{original.name}」？</span>
              <button className="btn btn-ghost" onClick={() => setPanel(undefined)}>
                取消
              </button>
              <button
                className="btn btn-pri"
                disabled={busy}
                onClick={() =>
                  run(async () => {
                    await api.remove(original);
                    open(empty());
                    refresh();
                  })
                }
              >
                确认删除
              </button>
            </div>
          )}
          {panel === "share" && (
            <div className="rh-code">
              <textarea
                aria-label="分享码"
                readOnly
                value={code}
                onFocus={(e) => e.target.select()}
              />
              <button
                className="btn btn-navy"
                onClick={() =>
                  run(async () => {
                    await navigator.clipboard.writeText(code);
                    setNotice("分享码已复制");
                  })
                }
              >
                复制分享码
              </button>
            </div>
          )}
          {panel === "practice" && check?.legal && !missing.length && (
            <PracticeHand catalog={catalog} cards={cards} zoom={setZoom} />
          )}
          <CardZoomModal card={zoom} onClose={() => setZoom(null)} />
        </>
      )}
    </section>
  );
}
