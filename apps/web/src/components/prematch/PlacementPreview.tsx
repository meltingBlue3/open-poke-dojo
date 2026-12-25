import { CardBackSvg } from "@open-poke-dojo/ui";
import type { PreMatchModel } from "./usePreMatchState";

export function PlacementPreview({
  model,
}: {
  model: PreMatchModel & { prompt: NonNullable<PreMatchModel["prompt"]> };
}) {
  const {
    isMobile,
    account,
    selectedActiveRef,
    selectedBenchRefs,
    prompt,
    playmat,
    handleToggleHandCard,
  } = model;
  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 12,
        padding: isMobile ? 12 : 16,
        borderRadius: 16,
        background: playmat.surfaceTint,
        border: "1px dashed rgba(27,42,74,0.22)",
      }}
    >
      {prompt.kind === "placement" && (
        <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 6 }}>
          <button
            disabled={!selectedActiveRef}
            aria-label="撤回战斗场选择"
            onClick={() => handleToggleHandCard(selectedActiveRef)}
            style={{
              width: isMobile ? 68 : 84,
              aspectRatio: "1 / 1.3967",
              borderRadius: 10,
              border: selectedActiveRef
                ? "2.5px solid var(--mint)"
                : "2px dashed rgba(27,42,74,0.3)",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              backgroundColor: "rgba(255,255,255,0.45)",
              overflow: "hidden",
            }}
          >
            {selectedActiveRef ? (
              <CardBackSvg backId={account.cosmetics.cardBackId} width="100%" highlighted />
            ) : (
              <span style={{ fontSize: 11, fontWeight: 800, color: "var(--ink2)" }}>战斗场</span>
            )}
          </button>
        </div>
      )}

      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          gap: 8,
          flexWrap: "wrap",
        }}
      >
        {Array.from({ length: Math.min(5, Math.max(prompt.max, 1)) }).map((_, idx) => {
          const ref = selectedBenchRefs[idx];
          return (
            <button
              disabled={!ref}
              aria-label={`撤回备战位 ${idx + 1}`}
              onClick={() => ref && handleToggleHandCard(ref)}
              key={idx}
              style={{
                width: isMobile ? 48 : 62,
                aspectRatio: "1 / 1.3967",
                borderRadius: 8,
                border: ref ? "2px solid var(--blue)" : "1.5px dashed rgba(27,42,74,0.22)",
                backgroundColor: "rgba(255,255,255,0.35)",
                overflow: "hidden",
              }}
            >
              {ref && <CardBackSvg backId={account.cosmetics.cardBackId} width="100%" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
