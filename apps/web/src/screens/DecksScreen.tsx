import { useState, useEffect } from "react";
import type { Format } from "@open-poke-dojo/cards/client";
import { encodeDeckShare } from "@open-poke-dojo/protocol/client";
import { catalog, catalogScope } from "../services/catalog";
import { apiClient } from "../services/apiClient";
import { UiIcon } from "@open-poke-dojo/ui";
import { useDojoStore } from "../services/dojoStore";
import { useDecksQuery } from "../services/queries";

import { checkDeckLegality, formatLabel, getDeckBreakdown } from "../utils/deckHelpers";
import { ShowcaseFan } from "../components/ShowcaseFan";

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
  const [importName, setImportName] = useState("导入卡组");
  const [importFormat, setImportFormat] = useState<Format>(catalog.formats[0]!);
  const [importCode, setImportCode] = useState("");
  const [importError, setImportError] = useState<string | null>(null);

  useEffect(() => {
    const dismiss = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setExporting(null);
        setImportOpen(false);
      }
    };
    window.addEventListener("keydown", dismiss);
    return () => window.removeEventListener("keydown", dismiss);
  }, []);
  const handleImport = async () => {
    try {
      const { cards: parsed } = await apiClient.importDeck({
        code: importCode.trim(),
        format: importFormat,
      });
      createDeck(importName, importFormat, parsed);
      setImportOpen(false);
      setImportCode("");
      setImportError(null);
      showToast("卡组清单代码导入成功");
      setRoute("builder");
    } catch {
      setImportError("卡组代码无效，或与当前卡池版本、赛制不匹配");
    }
  };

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

      <div className="decks-grid">
        {decks.map((deck) => {
          const info = getDeckBreakdown(deck.cards);
          const leg = checkDeckLegality(deck.cards, deck.format);
          const isActive = deck.id === account.defaultDeckId;
          return (
            <article className={`dk-tile ${isActive ? "is-act" : ""}`} key={deck.id}>
              <ShowcaseFan cards={info.coverCards} variant="dk" onZoom={setZoomCard} />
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
                {decks.length > 1 && (
                  <button
                    className="btn btn-line btn-sm"
                    title="删除"
                    onClick={() => deleteDeck(deck.id)}
                  >
                    <UiIcon name="trash" size={14} />
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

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
              aria-label="卡组代码"
              style={{
                width: "100%",
                padding: 12,
                fontSize: 13,
                background: "var(--surface2)",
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
      {importOpen && (
        <div
          role="dialog"
          aria-modal="true"
          onClick={() => setImportOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 80,
            backgroundColor: "rgba(15,25,45,0.6)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 16,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "min(92vw, 460px)",
              backgroundColor: "var(--surface)",
              borderRadius: 20,
              padding: 20,
              display: "flex",
              flexDirection: "column",
              gap: 12,
            }}
          >
            <h3 style={{ margin: 0, fontSize: 17, fontWeight: 900 }}>导入 OPD2 卡组代码</h3>
            <input
              type="text"
              value={importName}
              onChange={(e) => setImportName(e.target.value)}
              placeholder="卡组名称"
              style={{
                border: "1px solid var(--line)",
                borderRadius: 10,
                padding: "9px 12px",
                fontSize: 13.5,
              }}
            />
            <select
              value={importFormat}
              onChange={(e) => setImportFormat(e.target.value as Format)}
              style={{
                border: "1px solid var(--line)",
                borderRadius: 10,
                padding: "9px 12px",
                fontSize: 13.5,
              }}
            >
              {catalog.formats.map((format) => (
                <option key={format} value={format}>
                  {formatLabel(format)}
                </option>
              ))}
            </select>
            <textarea
              rows={3}
              value={importCode}
              onChange={(e) => setImportCode(e.target.value)}
              placeholder="粘贴 OPD2-... 卡组代码"
              style={{
                border: "1px solid var(--line)",
                borderRadius: 10,
                padding: "9px 12px",
                fontSize: 13,
              }}
            />
            {importError && (
              <div style={{ color: "var(--coral-d)", fontSize: 12, fontWeight: 700 }}>
                {importError}
              </div>
            )}
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 8 }}>
              <button
                type="button"
                onClick={() => setImportOpen(false)}
                style={{
                  border: "1px solid var(--line)",
                  borderRadius: 10,
                  padding: "8px 14px",
                  backgroundColor: "var(--surface)",
                  cursor: "pointer",
                }}
              >
                取消
              </button>
              <button
                type="button"
                onClick={handleImport}
                style={{
                  border: "none",
                  borderRadius: 10,
                  padding: "8px 16px",
                  backgroundColor: "var(--yellow)",
                  color: "var(--navy)",
                  fontWeight: 900,
                  cursor: "pointer",
                }}
              >
                确认导入
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
