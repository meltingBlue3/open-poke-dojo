import { useState } from "react";
import { CARD_CATALOG, exportDeckCode, parseDeckCode, type Format } from "@open-poke-dojo/cards";
import { UiIcon } from "@open-poke-dojo/ui";
import { useDojoStore } from "../services/dojoStore";
import { useDecksQuery } from "../services/queries";
import { useIsMobile } from "../hooks/useViewport";
import { checkDeckLegality, formatLabel, getDeckBreakdown } from "../utils/deckHelpers";
import { DeckFanCover } from "../components/DeckFanCover";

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
  const isMobile = useIsMobile();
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
  const [importOpen, setImportOpen] = useState(false);
  const [importName, setImportName] = useState("导入卡组");
  const [importFormat, setImportFormat] = useState<Format>("standard");
  const [importCode, setImportCode] = useState("");
  const [importError, setImportError] = useState<string | null>(null);

  const handleImport = () => {
    try {
      const parsed = parseDeckCode(importCode, CARD_CATALOG);
      createDeck(importName, importFormat, parsed);
      setImportOpen(false);
      setImportCode("");
      setImportError(null);
      showToast("卡组清单代码导入成功");
      setRoute("builder");
    } catch {
      setImportError("无效的 OPD1 卡组代码，请检查格式（例如 OPD1-32001x4-...）");
    }
  };

  return (
    <div
      style={{
        padding: isMobile ? "14px 14px 20px" : "24px 32px 32px",
        maxWidth: 1200,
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
          <h1 style={{ margin: 0, fontSize: isMobile ? 20 : 24, fontWeight: 900 }}>卡组中心</h1>
          <div style={{ marginTop: 8 }}>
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
              createDeck("新建测试卡组", "standard", []);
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

      <div
        style={{
          display: "grid",
          gridTemplateColumns: isMobile ? "1fr" : "repeat(3, minmax(0, 1fr))",
          gap: 16,
        }}
      >
        {decks.map((deck) => {
          const info = getDeckBreakdown(deck.cards);
          const leg = checkDeckLegality(deck.cards, deck.format);
          const isActive = deck.id === account.defaultDeckId;

          return (
            <article
              key={deck.id}
              style={{
                backgroundColor: "var(--surface)",
                borderRadius: 20,
                padding: 16,
                border: isActive ? `2px solid ${deck.accentHex}` : "1px solid var(--line)",
                display: "flex",
                flexDirection: "column",
                gap: 12,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 6,
                }}
              >
                <span
                  style={{
                    fontSize: 11,
                    fontWeight: 800,
                    padding: "2px 8px",
                    borderRadius: 999,
                    backgroundColor: leg.legal ? "#e6f8f1" : "#fff1f2",
                    color: leg.legal ? "var(--mint-d)" : "var(--coral-d)",
                  }}
                >
                  {formatLabel(deck.format)} · {info.total}/60
                </span>
                {isActive && (
                  <span style={{ fontSize: 11, fontWeight: 800, color: deck.accentHex }}>
                    当前主力
                  </span>
                )}
              </div>

              <DeckFanCover
                cards={info.coverCards}
                cardWidth={68}
                height={112}
                onCardClick={(card) => setZoomCard(card)}
              />

              <div>
                <h2 style={{ margin: 0, fontSize: 16, fontWeight: 900 }}>{deck.name}</h2>
                <div style={{ fontSize: 12, color: "var(--ink2)", marginTop: 4 }}>
                  宝可梦 {info.pokemon} · 训练家 {info.trainer} · 能量 {info.energy}
                </div>
                <div
                  style={{
                    display: "flex",
                    height: 6,
                    borderRadius: 999,
                    overflow: "hidden",
                    backgroundColor: "var(--line)",
                    marginTop: 6,
                  }}
                >
                  <div
                    style={{ width: `${(info.pokemon / 60) * 100}%`, backgroundColor: "#e04f33" }}
                  />
                  <div
                    style={{ width: `${(info.trainer / 60) * 100}%`, backgroundColor: "#2f80ed" }}
                  />
                  <div
                    style={{ width: `${(info.energy / 60) * 100}%`, backgroundColor: "#2ecc9a" }}
                  />
                </div>
              </div>

              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "1fr 1fr",
                  gap: 6,
                  marginTop: "auto",
                }}
              >
                <button
                  type="button"
                  data-testid={`edit-deck-${deck.id}`}
                  onClick={() => {
                    setEditingDeckId(deck.id);
                    setRoute("builder");
                  }}
                  style={{
                    border: "none",
                    borderRadius: 10,
                    padding: "8px 10px",
                    backgroundColor: "var(--navy)",
                    color: "#ffffff",
                    fontSize: 12.5,
                    fontWeight: 800,
                    cursor: "pointer",
                  }}
                >
                  编辑 / 试抽
                </button>
                <button
                  type="button"
                  onClick={() => {
                    updateProfile({ defaultDeckId: deck.id });
                    showToast(`已将「${deck.name}」设为主力卡组`);
                  }}
                  style={{
                    border: "1px solid var(--line)",
                    borderRadius: 10,
                    padding: "8px 10px",
                    backgroundColor: "var(--surface2)",
                    color: "var(--navy)",
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: "pointer",
                  }}
                >
                  {isActive ? "主力出战中" : "设为出战"}
                </button>
              </div>

              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  paddingTop: 6,
                  borderTop: "1px solid var(--line)",
                }}
              >
                <button
                  type="button"
                  onClick={() => {
                    try {
                      const code = exportDeckCode(deck.cards);
                      navigator.clipboard?.writeText(code).catch(() => undefined);
                      showToast(`已导出代码：${code.slice(0, 26)}...`);
                    } catch {
                      showToast("当前卡组内容无法导出代码");
                    }
                  }}
                  style={{
                    border: "none",
                    background: "none",
                    color: "var(--blue)",
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 4,
                  }}
                >
                  <UiIcon name="export" size={14} /> 导出代码
                </button>
                <div style={{ display: "flex", gap: 10 }}>
                  <button
                    type="button"
                    onClick={() => {
                      duplicateDeck(deck.id);
                      showToast("已复制卡组副本");
                    }}
                    style={{
                      border: "none",
                      background: "none",
                      color: "var(--ink2)",
                      fontSize: 12,
                      fontWeight: 700,
                      cursor: "pointer",
                    }}
                  >
                    复制
                  </button>
                  {decks.length > 1 && (
                    <button
                      type="button"
                      onClick={() => deleteDeck(deck.id)}
                      style={{
                        border: "none",
                        background: "none",
                        color: "var(--coral-d)",
                        fontSize: 12,
                        fontWeight: 700,
                        cursor: "pointer",
                      }}
                    >
                      删除
                    </button>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>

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
            <h3 style={{ margin: 0, fontSize: 17, fontWeight: 900 }}>导入 OPD1 卡组代码</h3>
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
              <option value="standard">标准赛制</option>
              <option value="expanded">开放赛制</option>
            </select>
            <textarea
              rows={3}
              value={importCode}
              onChange={(e) => setImportCode(e.target.value)}
              placeholder="粘贴 OPD1-... 卡组代码"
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
