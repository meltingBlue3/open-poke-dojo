import { CatalogRecovery } from "../CatalogRecovery";
import { UiIcon } from "@open-poke-dojo/ui";
import { formatLabel } from "../../utils/deckHelpers";
import { DeckCompositionBar } from "../DeckCompositionBar";
import type { BuilderModel } from "./useDeckBuilderState";

export function BuilderValidation({ model }: { model: BuilderModel }) {
  const {
    deck,
    deckFaces,
    facesReady,
    legality,
    breakdown,
    openTestHand,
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
      <div className={`builder-legality-bar ${legality.legal ? "is-legal" : "is-invalid"}`}>
        <div className="builder-legality-copy" data-testid="builder-legality-status">
          {!facesReady ? (
            deckFaces.isError ? (
              <CatalogRecovery error={deckFaces.error} retry={() => void deckFaces.refetch()} />
            ) : (
              <span>正在核对卡组…</span>
            )
          ) : legality.legal ? (
            <span className="builder-legality-ok">
              <UiIcon name="check" size={14} />
              {formatLabel(deck.format)} 合法 · {breakdown.total}/60 张
            </span>
          ) : (
            <ul className="builder-reason-list" data-testid="builder-legality-reasons">
              {legality.reasons.map((reason) => (
                <li key={reason}>{reason}</li>
              ))}
            </ul>
          )}
        </div>
        <button
          type="button"
          className="btn btn-y btn-sm"
          data-testid="open-test-hand-btn"
          disabled={!facesReady || !legality.legal}
          onClick={() => openTestHand()}
        >
          <UiIcon name="shuffle" size={14} />
          起手试抽
        </button>
      </div>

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
