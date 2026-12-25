import { useDojoStore } from "../../services/dojoStore";
import { EmptyState } from "../EmptyState";
import type { BuilderModel } from "./useDeckBuilderState";
import { BuilderDeckGrid } from "./BuilderDeckGrid";
import { BuilderDeckList } from "./BuilderDeckList";
import { BuilderValidation } from "./BuilderValidation";

export function BuilderDeckColumn({ model }: { model: BuilderModel }) {
  const {
    isMobile,
    updateDeck,
    deck,
    format,
    facesReady,
    scopedCards,
    breakdown,
    setMobileTab,
    viewMode,
    setViewMode,
  } = model;
  return (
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
      <BuilderValidation model={model} />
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
          <BuilderDeckGrid model={model} />
        ) : (
          <BuilderDeckList model={model} />
        )}
      </div>
    </section>
  );
}
