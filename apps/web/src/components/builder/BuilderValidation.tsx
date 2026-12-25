import { CatalogRecovery } from "../CatalogRecovery";
import { UiIcon } from "@open-poke-dojo/ui";
import { formatLabel } from "../../utils/deckHelpers";
import type { BuilderModel } from "./useDeckBuilderState";

export function BuilderValidation({ model }: { model: BuilderModel }) {
  const { deck, deckFaces, facesReady, legality, breakdown, openTestHand } = model;
  return (
    <>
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
    </>
  );
}
