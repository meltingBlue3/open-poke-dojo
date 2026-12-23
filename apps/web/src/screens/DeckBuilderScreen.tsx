import { CatalogPager, CatalogPrintTile } from "../components/CatalogPrintTile";
import { CatalogRecovery } from "../components/CatalogRecovery";
import { CatalogSelection } from "../components/CatalogSelection";
import "../components/catalogBrowse.css";
import type { PublicCatalogBrowseRow } from "@open-poke-dojo/protocol/client";
import { useCatalogBrowse, useBrowseSearch } from "../services/catalogBrowse";
import { useCallback, useMemo, useState } from "react";
import {
  drawNextTestCard,
  expandDeck,
  testHandStats,
  type Format,
} from "@open-poke-dojo/cards/client";
import {
  cardsForFormat,
  catalog as activeCatalog,
  sampleHand,
  ensurePrintFaces,
} from "../services/catalog";
import { CardBackSvg, CardFace, UiIcon, EnergyIcon, getAttributeMeta } from "@open-poke-dojo/ui";
import { useDojoStore } from "../services/dojoStore";
import { usePrintFaces, useDecksQuery } from "../services/queries";
import { useIsMobile } from "../hooks/useViewport";
import { checkDeckLegality, formatLabel, getDeckBreakdown } from "../utils/deckHelpers";
import { DeckCenterSubNav } from "./DecksScreen";
import { EmptyState } from "../components/EmptyState";
import { ImportDeckModal } from "../components/ImportDeckModal";

type TestHandSession = ReturnType<typeof sampleHand>;

export function DeckBuilderScreen() {
  const isMobile = useIsMobile();
  const account = useDojoStore((s) => s.account);
  const editingDeckId = useDojoStore((s) => s.editingDeckId);
  const updateDeck = useDojoStore((s) => s.updateDeck);
  const showToast = useDojoStore((s) => s.showToast);
  const setZoomCard = useDojoStore((s) => s.setZoomCard);

  const { data: decks } = useDecksQuery();
  const createDeck = useDojoStore((s) => s.createDeck);
  const [importOpen, setImportOpen] = useState(false);

  const deck = decks.find((d) => d.id === editingDeckId) ?? decks[0] ?? null;
  const format = deck?.format ?? activeCatalog.formats[0]!;
  const ids = deck?.cards.map((entry) => entry.printId) ?? [];
  const deckFaces = usePrintFaces(format, ids, Boolean(deck));
  const facesReady = ids.length === 0 || Boolean(deckFaces.data && !deckFaces.isError);
  const [selection, setSelection] = useState<{
    row: PublicCatalogBrowseRow;
    format: Format;
  } | null>(null);
  const dismissSelection = useCallback(() => setSelection(null), []);
  const [switchingFormat, setSwitchingFormat] = useState(false);
  const scopedCards = cardsForFormat(format);
  const legality = deck ? checkDeckLegality(deck.cards, deck.format) : null;
  const breakdown = deck ? getDeckBreakdown(deck.cards, deck.format) : null;

  const [mobileTab, setMobileTab] = useState<"deck" | "catalog">("deck");
  const [viewMode, setViewMode] = useState<"grid" | "list">("grid");
  const [search, setSearch] = useState("");
  const [attribute, setAttribute] = useState<number | null>(null);
  const [catFilter, setCatFilter] = useState<"all" | "pokemon" | "trainer" | "energy">("all");

  // Test Hand Simulator Modal state
  const [testHandOpen, setTestHandOpen] = useState(false);
  const [testSeed, setTestSeed] = useState(202612);
  const [testSession, setTestSession] = useState<TestHandSession | null>(null);
  const [revealPrizes, setRevealPrizes] = useState(false);
  const [statsSummary, setStatsSummary] = useState<ReturnType<typeof testHandStats> | null>(null);

  const countMap = useMemo(() => {
    const m = new Map<number, number>();
    if (!deck) return m;
    for (const item of deck.cards) m.set(item.printId, item.count);
    return m;
  }, [deck]);

  const { q, settled } = useBrowseSearch(search);
  const browse = useCatalogBrowse(
    {
      format,
      q,
      category: catFilter,
      attributes: attribute === null ? [] : [attribute],
      availability: "playable",
    },
    settled && Boolean(deck) && (!isMobile || mobileTab === "catalog"),
  );
  if (!deck || !legality || !breakdown) {
    return (
      <div style={{ padding: 0, width: "100%", margin: "0 auto" }}>
        <header
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 10,
            marginBottom: 20,
          }}
        >
          <DeckCenterSubNav active="builder" />
        </header>
        <EmptyState
          testId="builder-empty-state"
          icon="cards"
          title="还没有可编辑的卡组"
          description="就地新建一套空白卡组开始挑卡，或粘贴卡表或 OPD2 代码立即导入。"
          actions={[
            {
              label: "新建空白卡组",
              icon: "plus",
              testId: "builder-empty-create-btn",
              onClick: () => createDeck("新建测试卡组", activeCatalog.formats[0]!, []),
            },
            {
              label: "导入代码",
              variant: "secondary",
              icon: "import",
              testId: "builder-empty-import-btn",
              onClick: () => setImportOpen(true),
            },
          ]}
        />
        <ImportDeckModal open={importOpen} onClose={() => setImportOpen(false)} />
      </div>
    );
  }

  const adjustCard = async (printId: number, delta: number) => {
    try {
      if (delta > 0 && !(await ensurePrintFaces(format, [printId]))[printId]) {
        showToast("这张印刷在当前赛制不可用。");
        return;
      }
      const state = useDojoStore.getState();
      const latest = state.decks.find((d) => d.id === deck.id);
      if (
        !latest ||
        latest.format !== format ||
        state.route !== "builder" ||
        (state.editingDeckId && state.editingDeckId !== deck.id)
      )
        return;
      const current = latest.cards.find((c) => c.printId === printId)?.count ?? 0;
      if (
        (delta > 0 && latest.cards.reduce((n, c) => n + c.count, 0) >= 60) ||
        (delta < 0 && !current)
      )
        return;
      const next = Math.max(0, current + delta);
      const nextCards = latest.cards
        .filter((c) => c.printId !== printId)
        .concat(next ? [{ printId, count: next }] : []);
      updateDeck(latest.id, { cards: nextCards });
    } catch {
      showToast("卡牌资料加载失败，请重试。");
    }
  };

  const openTestHand = (nextSeed?: number) => {
    if (!facesReady || !legality.legal) return;
    const seedToUse = nextSeed ?? testSeed + 17;
    const expanded = expandDeck(deck.cards);
    const session = sampleHand(expanded, seedToUse, deck.format);
    const stats = testHandStats(100, (i) => sampleHand(expanded, seedToUse + i, deck.format));
    setTestSeed(seedToUse);
    setTestSession(session);
    setStatsSummary(stats);
    setRevealPrizes(false);
    setTestHandOpen(true);
  };

  const renderCatalogColumn = () => (
    <section
      style={{
        backgroundColor: "var(--surface)",
        borderRadius: 18,
        border: "1px solid var(--line)",
        padding: 14,
        display: "flex",
        flexDirection: "column",
        gap: 12,
      }}
    >
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 180px", position: "relative" }}>
          <input
            type="text"
            className="field-control field-control-compact field-control-muted"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="搜索此赛制可用卡牌"
            maxLength={160}
            placeholder="搜索卡名、系列或编号…"
            style={{
              width: "100%",
              padding: "8px 12px",
            }}
          />
        </div>
        <div style={{ display: "flex", gap: 4 }}>
          {(
            [
              { id: "all", label: "全部" },
              { id: "pokemon", label: "宝可梦" },
              { id: "trainer", label: "训练家" },
              { id: "energy", label: "能量" },
            ] as const
          ).map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setCatFilter(c.id);
                setAttribute(null);
              }}
              style={{
                border: "none",
                borderRadius: 9,
                padding: "6px 10px",
                backgroundColor: catFilter === c.id ? "var(--navy)" : "var(--surface2)",
                color: catFilter === c.id ? "#ffffff" : "var(--ink2)",
                fontSize: 12,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {catFilter !== "trainer" && (
        <div className="search-tools">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((code) => (
            <button
              key={code}
              aria-label={getAttributeMeta(code).label}
              aria-pressed={attribute === code}
              onClick={() => setAttribute(attribute === code ? null : code)}
            >
              <EnergyIcon code={code} size={20} />
            </button>
          ))}
        </div>
      )}
      <div
        style={{
          display: "grid",
          gridTemplateColumns: isMobile ? "repeat(3, 1fr)" : "repeat(4, minmax(0, 1fr))",
          gap: 10,
          maxHeight: isMobile ? "none" : "66vh",
          overflowY: "auto",
          paddingRight: 2,
        }}
      >
        {browse.error != null && (
          <div role="alert">
            <CatalogRecovery error={browse.error} retry={browse.retry} />
          </div>
        )}
        {!browse.page && !browse.error && <span role="status">正在加载可玩卡牌…</span>}
        {browse.page?.total === 0 && <span>没有匹配的可玩卡牌。</span>}
        {browse.page?.rows.map((card) => {
          const count = countMap.get(card.printId) ?? 0;

          return (
            <div key={card.printId} style={{ display: "flex", flexDirection: "column", gap: 5 }}>
              <div style={{ position: "relative" }}>
                <CatalogPrintTile
                  row={card}
                  showAvailability={false}
                  onOpen={() => setSelection({ row: card, format })}
                />
                {count > 0 && (
                  <span
                    style={{
                      position: "absolute",
                      top: 4,
                      right: 4,
                      backgroundColor: "var(--blue)",
                      color: "#ffffff",
                      fontSize: 10.5,
                      fontWeight: 800,
                      padding: "1px 6px",
                      borderRadius: 999,
                    }}
                  >
                    ×{count}
                  </span>
                )}
              </div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 4,
                }}
              >
                <button
                  type="button"
                  aria-label={`减少 ${card.name}`}
                  disabled={count === 0}
                  onClick={() => adjustCard(card.printId, -1)}
                  style={{
                    flex: 1,
                    border: "1px solid var(--line)",
                    borderRadius: 8,
                    padding: "4px 0",
                    backgroundColor: "var(--surface2)",
                    cursor: count > 0 ? "pointer" : "not-allowed",
                  }}
                >
                  -
                </button>
                <button
                  type="button"
                  aria-label={`添加 ${card.name}`}
                  data-testid={"catalog-add-" + card.printId}
                  disabled={breakdown.total >= 60}
                  onClick={() => adjustCard(card.printId, 1)}
                  style={{
                    flex: 1,
                    border: "none",
                    borderRadius: 8,
                    padding: "4px 0",
                    backgroundColor: "var(--navy)",
                    color: "#ffffff",
                    fontWeight: 800,
                    cursor: breakdown.total < 60 ? "pointer" : "not-allowed",
                  }}
                >
                  +
                </button>
              </div>
            </div>
          );
        })}
      </div>
      <CatalogPager
        prefix="builder"
        page={browse.page}
        index={browse.index}
        previous={browse.previous}
        next={browse.next}
      />
    </section>
  );

  const renderLiveDeckColumn = () => (
    <section
      style={{
        backgroundColor: "var(--surface)",
        borderRadius: 18,
        border: "1px solid var(--line)",
        padding: 14,
        display: "flex",
        flexDirection: "column",
        gap: 12,
      }}
    >
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
        <b>{breakdown.total}/60</b>{" "}
        <button
          type="button"
          onClick={() => setViewMode((v) => (v === "grid" ? "list" : "grid"))}
          style={{
            border: "1px solid var(--line)",
            borderRadius: 10,
            padding: "7px 10px",
            backgroundColor: "var(--surface2)",
            fontSize: 12,
            fontWeight: 700,
            cursor: "pointer",
          }}
        >
          {viewMode === "grid" ? "清单视图" : "卡面网格"}
        </button>
      </div>

      {/* Real-time Validation + Test Hand CTA */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 10,
          flexWrap: "wrap",
          padding: "10px 12px",
          borderRadius: 12,
          backgroundColor: legality.legal ? "#e6f8f1" : "#fff1f2",
          color: legality.legal ? "var(--mint-d)" : "var(--coral-d)",
        }}
      >
        <div data-testid="builder-legality-status" style={{ fontSize: 12.5, fontWeight: 800 }}>
          {!facesReady ? (
            deckFaces.isError ? (
              <CatalogRecovery error={deckFaces.error} retry={() => void deckFaces.refetch()} />
            ) : (
              "正在核对卡组…"
            )
          ) : legality.legal ? (
            `${formatLabel(deck.format)} 合法 · ${breakdown.total}/60 张`
          ) : (
            (legality.reasons[0] ?? "卡组尚未满足 60 张规则")
          )}
        </div>
        <button
          type="button"
          data-testid="open-test-hand-btn"
          disabled={!facesReady || !legality.legal}
          onClick={() => openTestHand()}
          style={{
            border: "none",
            borderRadius: 10,
            padding: "7px 14px",
            backgroundColor: legality.legal ? "var(--yellow)" : "var(--line)",
            color: legality.legal ? "var(--navy)" : "var(--ink3)",
            fontSize: 12.5,
            fontWeight: 900,
            cursor: legality.legal ? "pointer" : "not-allowed",
            display: "inline-flex",
            alignItems: "center",
            gap: 5,
          }}
        >
          <UiIcon name="shuffle" size={14} />
          起手试抽
        </button>
      </div>

      <div className="dk-ratio">
        <i className="p" style={{ flex: breakdown.pokemon }} />
        <i className="t" style={{ flex: breakdown.trainer }} />
        <i className="e" style={{ flex: breakdown.energy }} />
      </div>
      {/* Live Deck Cards */}
      {facesReady && deck.cards.some((entry) => !scopedCards[entry.printId]) && (
        <button
          type="button"
          className="btn btn-line btn-sm"
          onClick={() => {
            const latest = useDojoStore.getState().decks.find((d) => d.id === deck.id);
            if (latest?.format === format && latest.cards === deck.cards)
              updateDeck(deck.id, {
                cards: deck.cards.filter((entry) => !!scopedCards[entry.printId]),
              });
          }}
        >
          移除全部当前赛制不可用卡牌
        </button>
      )}
      <div style={{ maxHeight: isMobile ? "none" : "58vh", overflowY: "auto" }}>
        {deck.cards.length === 0 ? (
          <EmptyState
            compact
            testId="builder-draft-empty-state"
            icon="plus"
            title="当前卡组为空（0/60）"
            description={
              isMobile
                ? "切换到「添加卡牌」标签，挑选宝可梦、训练家与能量。"
                : "在左侧全卡库中点击 + 按钮，添加卡牌至 60 张。"
            }
            actions={
              isMobile
                ? [
                    {
                      label: "前往添加卡牌",
                      icon: "plus",
                      testId: "builder-mobile-goto-catalog-btn",
                      onClick: () => setMobileTab("catalog"),
                    },
                  ]
                : undefined
            }
          />
        ) : !facesReady ? (
          <p role="status">等待卡组资料…</p>
        ) : viewMode === "grid" ? (
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(4,minmax(0,1fr))",
              gap: 8,
            }}
          >
            {deck.cards.map(({ printId, count }) => {
              const card = scopedCards[printId];
              if (!card)
                return (
                  <div key={printId} data-testid={`deck-unavailable-${printId}`}>
                    <span>
                      当前赛制不可用 · #{printId} ×{count}
                    </span>
                    <span> · 请移除不可用牌</span>
                  </div>
                );
              return (
                <div key={printId} style={{ position: "relative" }}>
                  <CardFace
                    card={card}
                    width="100%"
                    density="micro"
                    onClick={() => setZoomCard(card)}
                  />
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      marginTop: 4,
                      backgroundColor: "var(--surface2)",
                      borderRadius: 8,
                      padding: "2px 4px",
                      fontSize: 11,
                      fontWeight: 800,
                    }}
                  >
                    <button
                      type="button"
                      data-testid={`deck-dec-${printId}`}
                      onClick={() => adjustCard(printId, -1)}
                      style={{
                        border: "none",
                        background: "none",
                        cursor: "pointer",
                        fontWeight: 900,
                      }}
                    >
                      -
                    </button>
                    <span data-testid={`deck-count-${printId}`}>×{count}</span>
                    <button
                      type="button"
                      data-testid={`deck-inc-${printId}`}
                      onClick={() => adjustCard(printId, 1)}
                      style={{
                        border: "none",
                        background: "none",
                        cursor: "pointer",
                        fontWeight: 900,
                      }}
                    >
                      +
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {deck.cards.map(({ printId, count }) => {
              const card = scopedCards[printId];
              if (!card)
                return (
                  <div key={printId} data-testid={`deck-unavailable-${printId}`}>
                    <span>
                      当前赛制不可用 · #{printId} ×{count}
                    </span>
                    <span> · 请移除不可用牌</span>
                  </div>
                );
              return (
                <div
                  key={printId}
                  style={{
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "space-between",
                    padding: "7px 10px",
                    borderRadius: 10,
                    backgroundColor: "var(--surface2)",
                    fontSize: 13,
                  }}
                >
                  <span style={{ fontWeight: 700 }}>{card.name}</span>
                  <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
                    <button
                      type="button"
                      onClick={() => adjustCard(printId, -1)}
                      style={{
                        border: "1px solid var(--line)",
                        borderRadius: 6,
                        width: 24,
                        height: 24,
                        backgroundColor: "#fff",
                      }}
                    >
                      -
                    </button>
                    <span style={{ minWidth: 20, textAlign: "center", fontWeight: 800 }}>
                      {count}
                    </span>
                    <button
                      type="button"
                      onClick={() => adjustCard(printId, 1)}
                      style={{
                        border: "1px solid var(--line)",
                        borderRadius: 6,
                        width: 24,
                        height: 24,
                        backgroundColor: "#fff",
                      }}
                    >
                      +
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );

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
          gap: 10,
          marginBottom: 16,
        }}
      >
        <div>
          <div style={{ marginTop: 0 }}>
            <DeckCenterSubNav active="builder" />
          </div>
        </div>
        <input
          type="text"
          className="field-control field-control-strong"
          value={deck.name}
          onChange={(e) => updateDeck(deck.id, { name: e.target.value })}
          style={{
            width: isMobile ? "100%" : 220,
            flex: "1 1 140px",
            padding: "7px 10px",
          }}
        />
        <select
          className="field-control field-control-compact"
          value={deck.format}
          disabled={switchingFormat}
          onChange={async (e) => {
            const next = e.target.value as Format;
            setSwitchingFormat(true);
            try {
              const nextCards = await ensurePrintFaces(next, ids);
              // Edits may have completed while the requested profile was loading.
              const latest = useDojoStore.getState().decks.find((item) => item.id === deck.id);
              if (!latest || latest.format !== deck.format) return;
              if (latest.cards.some((entry) => !ids.includes(entry.printId))) {
                showToast("卡组已变更，请重新选择赛制。");
                return;
              }
              if (latest.cards.some((entry) => !nextCards[entry.printId])) {
                showToast("这套卡组包含目标赛制不可用卡牌，请先移除再切换赛制。");
                return;
              }
              setTestHandOpen(false);
              setTestSession(null);
              updateDeck(latest.id, { format: next });
            } catch {
              showToast("目标赛制目录加载失败，请重试。");
            } finally {
              setSwitchingFormat(false);
            }
          }}
          style={{ fontWeight: 700 }}
        >
          {!activeCatalog.formats.includes(deck.format) && (
            <option disabled value={deck.format}>
              {formatLabel(deck.format)}（已不可用）
            </option>
          )}
          {activeCatalog.formats.map((format) => (
            <option key={format} value={format}>
              {formatLabel(format)}
            </option>
          ))}
        </select>
        {switchingFormat && <span role="status">正在加载目标赛制…</span>}
      </header>

      {isMobile ? (
        <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "1fr 1fr",
              backgroundColor: "var(--surface)",
              borderRadius: 12,
              padding: 4,
              border: "1px solid var(--line)",
            }}
          >
            <button
              type="button"
              onClick={() => setMobileTab("deck")}
              style={{
                border: "none",
                borderRadius: 9,
                padding: "8px 0",
                backgroundColor: mobileTab === "deck" ? "var(--navy)" : "transparent",
                color: mobileTab === "deck" ? "#ffffff" : "var(--ink2)",
                fontWeight: 800,
                fontSize: 13,
              }}
            >
              当前卡组 ({breakdown.total}/60)
            </button>
            <button
              type="button"
              onClick={() => setMobileTab("catalog")}
              style={{
                border: "none",
                borderRadius: 9,
                padding: "8px 0",
                backgroundColor: mobileTab === "catalog" ? "var(--navy)" : "transparent",
                color: mobileTab === "catalog" ? "#ffffff" : "var(--ink2)",
                fontWeight: 800,
                fontSize: 13,
              }}
            >
              添加卡牌
            </button>
          </div>
          {mobileTab === "deck" ? renderLiveDeckColumn() : renderCatalogColumn()}
        </div>
      ) : (
        <div
          style={{
            display: "grid",
            gridTemplateColumns: "minmax(0, 1.15fr) minmax(0, 1fr)",
            gap: 16,
            alignItems: "start",
          }}
        >
          {renderCatalogColumn()}
          {renderLiveDeckColumn()}
        </div>
      )}

      {selection && selection.format === format && (
        <CatalogSelection
          key={selection.row.printId}
          row={selection.row}
          format={format}
          onClose={dismissSelection}
        />
      )}
      {/* Test Hand Simulator Modal */}
      {testHandOpen && testSession && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="test-hand-modal"
          onClick={() => setTestHandOpen(false)}
          style={{
            position: "fixed",
            inset: 0,
            zIndex: 85,
            backgroundColor: "rgba(15, 25, 45, 0.7)",
            backdropFilter: "blur(6px)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            padding: 14,
          }}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "min(96vw, 760px)",
              maxHeight: "88vh",
              backgroundColor: "var(--surface)",
              borderRadius: 22,
              padding: isMobile ? 16 : 22,
              overflowY: "auto",
              display: "flex",
              flexDirection: "column",
              gap: 16,
            }}
          >
            <div
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
              }}
            >
              <div>
                <h2 style={{ margin: 0, fontSize: 18, fontWeight: 900 }}>起手 7 张试抽模拟器</h2>
                <div style={{ fontSize: 12, color: "var(--ink2)", marginTop: 2 }}>
                  {deck.name} · 剩余牌库 {testSession.remainingDeck.length} 张
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTestHandOpen(false)}
                style={{ border: "none", background: "none", cursor: "pointer" }}
              >
                <UiIcon name="close" size={20} />
              </button>
            </div>

            {/* Stats Bar */}
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 8,
                alignItems: "center",
                justifyContent: "space-between",
                padding: "10px 12px",
                borderRadius: 12,
                backgroundColor: "var(--surface2)",
              }}
            >
              <span
                data-testid="test-hand-status"
                style={{
                  fontSize: 12.5,
                  fontWeight: 800,
                  color: testSession.isMandatoryMulligan ? "var(--coral-d)" : "var(--mint-d)",
                }}
              >
                {testSession.isMandatoryMulligan
                  ? "本次起手无基础宝可梦，需触发重抽（Mulligan）"
                  : `起手含 ${testSession.basicIndices.length} 张基础宝可梦，可直接开局`}
              </span>
              {statsSummary && (
                <span style={{ fontSize: 12, color: "var(--ink2)", fontWeight: 700 }}>
                  100 次模拟基础率 {Math.round(statsSummary.basicRate * 100)}% · 平均基础{" "}
                  {statsSummary.averageOpeningBasics.toFixed(1)} 张
                </span>
              )}
            </div>

            {/* Hand Cards */}
            <div>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: 8,
                }}
              >
                <span style={{ fontSize: 13, fontWeight: 800 }}>
                  当前试抽手牌（<span data-testid="test-hand-count">{testSession.hand.length}</span>{" "}
                  张）
                </span>
                <div style={{ display: "flex", gap: 8 }}>
                  <button
                    type="button"
                    data-testid="test-hand-draw-one-btn"
                    onClick={() => setTestSession((prev) => (prev ? drawNextTestCard(prev) : prev))}
                    style={{
                      border: "1px solid var(--line)",
                      borderRadius: 9,
                      padding: "6px 12px",
                      backgroundColor: "var(--surface)",
                      color: "var(--navy)",
                      fontSize: 12.5,
                      fontWeight: 800,
                      cursor: "pointer",
                    }}
                  >
                    + 抽 1 张
                  </button>
                  <button
                    type="button"
                    data-testid="test-hand-redealt-btn"
                    onClick={() => openTestHand(testSeed + 31)}
                    style={{
                      border: "none",
                      borderRadius: 9,
                      padding: "6px 12px",
                      backgroundColor: "var(--yellow)",
                      color: "var(--navy)",
                      fontSize: 12.5,
                      fontWeight: 900,
                      cursor: "pointer",
                    }}
                  >
                    重新发牌
                  </button>
                </div>
              </div>

              <div
                data-testid="test-hand-cards"
                style={{
                  display: "grid",
                  gridTemplateColumns: isMobile ? "repeat(4, 1fr)" : "repeat(7, minmax(0, 1fr))",
                  gap: 8,
                }}
              >
                {testSession.hand.map((pid, idx) => {
                  const card = scopedCards[pid];
                  if (!card) return null;
                  const isBasicHit = testSession.basicIndices.includes(idx);
                  return (
                    <CardFace
                      key={`${pid}-${idx}`}
                      card={card}
                      width="100%"
                      density="compact"
                      playable={isBasicHit}
                      onClick={() => setZoomCard(card)}
                    />
                  );
                })}
              </div>
            </div>

            {/* 6 Prize Cards with Reveal Toggle */}
            <div style={{ borderTop: "1px solid var(--line)", paddingTop: 14 }}>
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  marginBottom: 10,
                }}
              >
                <span style={{ fontSize: 13, fontWeight: 800 }}>6 张奖赏卡位</span>
                <button
                  type="button"
                  data-testid="test-hand-prize-toggle-btn"
                  onClick={() => setRevealPrizes((v) => !v)}
                  style={{
                    border: "1px solid var(--line)",
                    borderRadius: 9,
                    padding: "6px 12px",
                    backgroundColor: revealPrizes ? "var(--navy)" : "var(--surface2)",
                    color: revealPrizes ? "#ffffff" : "var(--navy)",
                    fontSize: 12,
                    fontWeight: 800,
                    cursor: "pointer",
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 5,
                  }}
                >
                  <UiIcon name={revealPrizes ? "eye-off" : "eye"} size={14} />
                  {revealPrizes ? "隐藏奖赏卡" : "透视 6 张奖赏卡"}
                </button>
              </div>
              <div
                data-testid="test-hand-prizes"
                data-prizes-revealed={revealPrizes ? "true" : "false"}
                style={{
                  display: "grid",
                  gridTemplateColumns: isMobile ? "repeat(3, 1fr)" : "repeat(6, minmax(0, 1fr))",
                  gap: 8,
                }}
              >
                {testSession.prizes.map((pid, idx) => {
                  const card = scopedCards[pid];
                  if (!revealPrizes || !card) {
                    return (
                      <CardBackSvg
                        key={`pr-${idx}`}
                        backId={account.cosmetics.cardBackId}
                        width="100%"
                      />
                    );
                  }
                  return (
                    <CardFace
                      key={`pr-${pid}-${idx}`}
                      card={card}
                      width="100%"
                      density="compact"
                      onClick={() => setZoomCard(card)}
                    />
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
