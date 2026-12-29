import { DeckCompositionBar } from "../DeckCompositionBar";
import type { BuilderModel } from "./useDeckBuilderState";

export function BuilderValidation({ model }: { model: BuilderModel }) {
  const {
    facesReady,
    legality,
    breakdown,
    removeUnavailableCards,
    trimOverflowCards,
    jumpToCatalogPreset,
  } = model;

  const hasUnavailable =
    facesReady && (legality.missingCards.length > 0 || legality.formatViolations.length > 0);
  const hasCopyOverflow =
    facesReady &&
    (legality.copyViolations.length > 0 ||
      legality.radiantViolations.length > 0 ||
      legality.aceSpecViolations.length > 0 ||
      legality.prismStarViolations.length > 0);

  return (
    <div className="builder-validation-wrap">
      {facesReady && !legality.legal && (
        <ul className="builder-reason-list" data-testid="builder-legality-reasons">
          {legality.reasons.map((reason) => (
            <li key={reason}>{reason}</li>
          ))}
        </ul>
      )}

      {facesReady &&
        !legality.legal &&
        (hasUnavailable || hasCopyOverflow || legality.noOrdinaryBasic) && (
          <div className="builder-fix-bar" data-testid="builder-guided-fixes">
            {hasUnavailable && (
              <button
                type="button"
                className="btn btn-line btn-xs"
                data-testid="builder-fix-unavailable-btn"
                onClick={removeUnavailableCards}
              >
                移除全部不可用卡牌
              </button>
            )}
            {hasCopyOverflow && (
              <button
                type="button"
                className="btn btn-line btn-xs"
                data-testid="builder-fix-overflow-btn"
                onClick={trimOverflowCards}
              >
                裁剪超限卡牌至上限
              </button>
            )}
            {legality.noOrdinaryBasic && (
              <button
                type="button"
                className="btn btn-line btn-xs"
                data-testid="builder-fix-basic-btn"
                onClick={() => jumpToCatalogPreset("basic_pokemon")}
              >
                去挑基础宝可梦
              </button>
            )}
          </div>
        )}

      <DeckCompositionBar
        pokemon={breakdown.pokemon}
        trainer={breakdown.trainer}
        energy={breakdown.energy}
        total={breakdown.total}
      />
    </div>
  );
}
