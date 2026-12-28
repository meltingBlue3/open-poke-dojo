import { CardBackSvg } from "@open-poke-dojo/ui";
import type { PreMatchModel } from "./usePreMatchState";

export function PlacementPreview({
  model,
}: {
  model: PreMatchModel & { prompt: NonNullable<PreMatchModel["prompt"]> };
}) {
  const { account, selectedActiveRef, selectedBenchRefs, prompt, handleToggleHandCard } = model;
  return (
    <div className="pm-preview-well">
      {prompt.kind === "placement" && (
        <div className="pm-preview-active-row">
          <button
            type="button"
            disabled={!selectedActiveRef}
            aria-label="撤回战斗场选择"
            className={`pm-slot-btn active-slot ${selectedActiveRef ? "is-filled" : ""}`.trim()}
            onClick={() => handleToggleHandCard(selectedActiveRef)}
          >
            {selectedActiveRef ? (
              <CardBackSvg backId={account.cosmetics.cardBackId} width="100%" highlighted />
            ) : (
              <span className="pm-slot-placeholder">战斗场</span>
            )}
          </button>
        </div>
      )}

      <div className="pm-preview-bench-row">
        {Array.from({ length: Math.min(5, Math.max(prompt.max, 1)) }).map((_, idx) => {
          const ref = selectedBenchRefs[idx];
          return (
            <button
              type="button"
              disabled={!ref}
              aria-label={`撤回备战位 ${idx + 1}`}
              className={`pm-slot-btn bench-slot ${ref ? "is-filled" : ""}`.trim()}
              onClick={() => ref && handleToggleHandCard(ref)}
              key={idx}
            >
              {ref && <CardBackSvg backId={account.cosmetics.cardBackId} width="100%" />}
            </button>
          );
        })}
      </div>
    </div>
  );
}
