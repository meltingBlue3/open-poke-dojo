import { useState, useEffect } from "react";
import { encodeDeckShare } from "@open-poke-dojo/protocol/client";
import { catalog, catalogScope } from "../services/catalog";
import { CardBackSvg, UiIcon } from "@open-poke-dojo/ui";
import { useDojoStore } from "../services/dojoStore";
import { useDecksQuery } from "../services/queries";

import { checkDeckLegality, formatLabel, getDeckBreakdown } from "../utils/deckHelpers";
import { ShowcaseFan } from "../components/ShowcaseFan";
import { EmptyState } from "../components/EmptyState";
import { ImportDeckModal } from "../components/ImportDeckModal";

export function DeckCenterSubNav({ active }: { active: "decks" | "builder" | "gallery" }) {
  const setRoute = useDojoStore((s) => s.setRoute);
  return (
    <div
      style={{
        display: "inline-flex",
        gap: 6,
        backgroundColor: "var(--surface)",
        padding: 4,
        borderRadius: 12,
        border: "1px solid var(--line)",
      }}
    >
      {(
        [
          { id: "decks", label: "我的卡组" },
          { id: "builder", label: "实时构筑器" },
          { id: "gallery", label: "卡牌图鉴" },
        ] as const
      ).map((tab) => (
        <button
          key={tab.id}
          type="button"
          data-testid={`deck-subnav-${tab.id}`}
          onClick={() => setRoute(tab.id)}
          style={{
            border: "none",
            borderRadius: 9,
            padding: "7px 14px",
            backgroundColor: active === tab.id ? "var(--navy)" : "transparent",
            color: active === tab.id ? "#ffffff" : "var(--ink2)",
            fontSize: 13,
            fontWeight: 800,
            cursor: "pointer",
          }}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

export function DecksScreen() {
  const account = useDojoStore((s) => s.account);
  const setRoute = useDojoStore((s) => s.setRoute);
  const setEditingDeckId = useDojoStore((s) => s.setEditingDeckId);
  const createDeck = useDojoStore((s) => s.createDeck);
  const duplicateDeck = useDojoStore((s) => s.duplicateDeck);
  const deleteDeck = useDojoStore((s) => s.deleteDeck);
  const updateProfile = useDojoStore((s) => s.updateProfile);
  const setZoomCard = useDojoStore((s) => s.setZoomCard);
  const showToast = useDojoStore((s) => s.showToast);

  const { data: decks } = useDecksQuery();
  const [exporting, setExporting] = useState<{ name: string; code: string } | null>(null);
  const [importOpen, setImportOpen] = useState(false);

  useEffect(() => {
    const dismiss = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setExporting(null);
      }
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, []);

  return (
    <div
      style={{
        padding: 0,
        width: "100%",
        margin: "0 auto",
      }}
    >
      <header
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 12,
          marginBottom: 20,
        }}
      >
        <div>
          <div style={{ marginTop: 0 }}>
            <DeckCenterSubNav active="decks" />
          </div>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          <button
            type="button"
            data-testid="import-deck-open-btn"
            onClick={() => setImportOpen(true)}
            style={{
              border: "1.5px solid var(--line)",
              borderRadius: 11,
              padding: "9px 14px",
              backgroundColor: "var(--surface)",
              color: "var(--navy)",
              fontSize: 13,
              fontWeight: 700,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            <UiIcon name="import" size={15} />
            导入代码
          </button>
          <button
            type="button"
            data-testid="create-deck-btn"
            onClick={() => {
              createDeck("新建测试卡组", catalog.formats[0]!, []);
              setRoute("builder");
            }}
            style={{
              border: "none",
              borderRadius: 11,
              padding: "9px 16px",
              backgroundColor: "var(--yellow)",
              color: "var(--navy)",
              fontSize: 13,
              fontWeight: 900,
              cursor: "pointer",
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
            }}
          >
            <UiIcon name="plus" size={15} />
            新建卡组
          </button>
        </div>
      </header>

      {decks.length === 0 ? (
        <EmptyState
          testId="decks-empty-state"
          illustration={
            <svg width="64" height="54" viewBox="0 0 64 54" fill="none">
              <rect
                x="8"
                y="11"
                width="28"
                height="38"
                rx="5"
                transform="rotate(-10 8 11)"
                stroke="#94a8c6"
                strokeWidth="1.8"
                strokeDasharray="4 3"
                fill="#f2f6fc"
              />
              <rect
                x="28"
                y="6"
                width="28"
                height="38"
                rx="5"
                transform="rotate(10 28 6)"
                stroke="#94a8c6"
                strokeWidth="1.8"
                strokeDasharray="4 3"
                fill="#f2f6fc"
              />
              <rect
                x="18"
                y="6"
                width="28"
                height="38"
                rx="5"
                stroke="#1b2a4a"
                strokeWidth="2"
                fill="#ffffff"
              />
              <path
                d="M32 19v12M26 25h12"
                stroke="#2f80ed"
                strokeWidth="2.2"
                strokeLinecap="round"
              />
            </svg>
          }
          title="还没有保存的卡组"
          description="从零构筑你的第一套 60 张卡组，或粘贴卡表或 OPD2 代码一键导入。"
          actions={[
            {
              label: "新建卡组",
              icon: "plus",
              testId: "decks-empty-create-btn",
              onClick: () => {
                createDeck("新建测试卡组", catalog.formats[0]!, []);
                setRoute("builder");
              },
            },
            {
              label: "导入代码",
              variant: "secondary",
              icon: "import",
              testId: "decks-empty-import-btn",
              onClick: () => setImportOpen(true),
            },
          ]}
        />
      ) : (
        <div className="decks-grid">
          {decks.map((deck) => {
            const info = getDeckBreakdown(deck.cards, deck.format);
            const leg = checkDeckLegality(deck.cards, deck.format);
            const isActive = deck.id === account.defaultDeckId;
            return (
              <article className={`dk-tile ${isActive ? "is-act" : ""}`} key={deck.id}>
                {info.coverCards.length > 0 ? (
                  <ShowcaseFan cards={info.coverCards} variant="dk" onZoom={setZoomCard} />
                ) : (
                  <div
                    className="dk-top water"
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                      opacity: 0.72,
                    }}
                  >
                    <CardBackSvg backId={account.cosmetics.cardBackId} width={64} />
                  </div>
                )}
                {isActive && <span className="pill pill-ok">出战中</span>}
                <span className={leg.legal ? "pill pill-dark" : "pill pill-err"}>
                  {info.total}/60
                </span>
                <div className="dk-head">
                  <b>{deck.name}</b>
                  <span className="pill">{formatLabel(deck.format)}</span>
                </div>
                <div className="dk-ratio">
                  <i className="p" style={{ flex: info.pokemon }} />
                  <i className="t" style={{ flex: info.trainer }} />
                  <i className="e" style={{ flex: info.energy }} />
                </div>
                <div className="dk-nums">
                  <span>宝可梦 {info.pokemon}</span>
                  <span>训练家 {info.trainer}</span>
                  <span>能量 {info.energy}</span>
                </div>
                <div className="deck-actions">
                  <button
                    className="btn btn-navy btn-sm"
                    data-testid={`edit-deck-${deck.id}`}
                    onClick={() => {
                      setEditingDeckId(deck.id);
                      setRoute("builder");
                    }}
                  >
                    编辑 / 试抽
                  </button>
                  <button
                    className="btn btn-ghost btn-sm"
                    disabled={isActive}
                    onClick={() => {
                      updateProfile({ defaultDeckId: deck.id });
                      showToast(`已将「${deck.name}」设为主力卡组`);
                    }}
                  >
                    {isActive ? "已出战" : "设为出战"}
                  </button>
                  <button
                    className="btn btn-line btn-sm"
                    title="复制"
                    onClick={() => {
                      duplicateDeck(deck.id);
                      showToast("已复制卡组副本");
                    }}
                  >
                    <UiIcon name="duplicate" size={14} />
                  </button>
                  <button
                    className="btn btn-line btn-sm"
                    title="导出代码"
                    onClick={async () => {
                      try {
                        setExporting({
                          name: deck.name,
                          code: encodeDeckShare({
                            ...catalogScope(),
                            format: deck.format,
                            cards: deck.cards,
                          }),
                        });
                      } catch {
                        showToast("当前卡组内容无法导出代码");
                      }
                    }}
                  >
                    <UiIcon name="export" size={14} />
                  </button>
                  <button
                    className="btn btn-line btn-sm"
                    title="删除"
                    aria-label="删除"
                    data-testid={`delete-deck-${deck.id}`}
                    onClick={() => deleteDeck(deck.id)}
                  >
                    <UiIcon name="trash" size={14} />
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {exporting && (
        <div className="notice-shade" onClick={() => setExporting(null)}>
          <section
            className="card-box"
            role="dialog"
            aria-label="导出代码"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="box-hd">
              <h3>{exporting.name}</h3>
              <button className="ico-btn" aria-label="关闭导出" onClick={() => setExporting(null)}>
                <UiIcon name="close" />
              </button>
            </div>
            <textarea
              readOnly
              className="field-control field-control-compact field-control-muted"
              aria-label="卡组代码"
              style={{
                width: "100%",
                padding: 12,
                borderRadius: 12,
                marginBottom: 10,
              }}
              rows={5}
              value={exporting.code}
              onFocus={(e) => e.currentTarget.select()}
            />
            <button
              className="btn btn-y btn-full"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(exporting.code);
                  setExporting(null);
                  showToast("已复制卡组代码");
                } catch {
                  showToast("请选中卡组代码手动复制");
                }
              }}
            >
              复制代码
            </button>
          </section>
        </div>
      )}
      <ImportDeckModal open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
}
