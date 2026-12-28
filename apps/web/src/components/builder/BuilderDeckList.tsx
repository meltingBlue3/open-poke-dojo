import { EnergyIcon } from "@open-poke-dojo/ui";
import {
  checkCanAddCard,
  pokemonStageLabel,
  trainerSubtypeLabel,
  type GroupedDeckEntry,
} from "../../utils/deckBuilderUtils";
import { BuilderUnavailableBox } from "./BuilderUnavailableBox";
import type { BuilderModel } from "./useDeckBuilderState";

function BuilderDeckListRow({ entry, model }: { entry: GroupedDeckEntry; model: BuilderModel }) {
  const { setZoomCard, deck, scopedCards, violations, adjustCard } = model;
  const { printId, count, card } = entry;
  const addCheck = checkCanAddCard(deck.cards, card, scopedCards, 1);
  const cardIssues = violations.get(printId);
  const metaTag =
    card.category === "pokemon"
      ? pokemonStageLabel(card.stage)
      : card.category === "trainer"
        ? trainerSubtypeLabel(card.subtype)
        : card.basic
          ? "基本"
          : "特殊";

  return (
    <div
      className={`builder-list-row${cardIssues?.length ? " has-violation" : ""}`}
      data-testid={`deck-list-row-${printId}`}
    >
      <button
        type="button"
        className="builder-list-card-btn"
        aria-label={`预览 ${card.name}`}
        onClick={() => setZoomCard(card)}
      >
        {card.attribute ? (
          <EnergyIcon code={card.attribute} size={17} />
        ) : (
          <span className={`builder-list-cat-pill is-${card.category}`}>{metaTag}</span>
        )}
        <span className="builder-list-name-block">
          <b>{card.name}</b>
          <small>
            {metaTag} · {card.setCode} {card.collectorNumber}
            {card.hp ? ` · HP ${card.hp}` : ""}
          </small>
        </span>
        {cardIssues && cardIssues.length > 0 && (
          <span className="pill pill-err builder-list-issue">{cardIssues[0]}</span>
        )}
      </button>

      <div className="builder-list-stepper">
        <button
          type="button"
          className="btn btn-line btn-xs"
          aria-label={`减少 ${card.name}`}
          data-testid={`deck-dec-${printId}`}
          onClick={() => void adjustCard(printId, -1)}
        >
          -
        </button>
        <span data-testid={`deck-count-${printId}`}>{count}</span>
        <button
          type="button"
          className="btn btn-line btn-xs"
          aria-label={`增加 ${card.name}`}
          title={addCheck.allowed ? "增加 1 张" : addCheck.reason}
          disabled={!addCheck.allowed}
          data-testid={`deck-inc-${printId}`}
          onClick={() => void adjustCard(printId, 1)}
        >
          +
        </button>
      </div>
    </div>
  );
}

export function BuilderDeckList({ model }: { model: BuilderModel }) {
  const { grouped } = model;

  return (
    <div className="builder-deck-sections">
      <BuilderUnavailableBox model={model} />
      {grouped.sections.map((section) => {
        if (section.entries.length === 0) return null;
        return (
          <div
            key={section.id}
            className="builder-deck-section"
            data-testid={`builder-list-section-${section.id}`}
          >
            <div className="builder-section-hd">
              <span>
                <i className={`builder-sec-dot is-${section.id}`} aria-hidden="true" />
                {section.label}
              </span>
              <small>{section.total} 张</small>
            </div>
            <div className="builder-list-rows">
              {section.entries.map((entry) => (
                <BuilderDeckListRow key={entry.printId} entry={entry} model={model} />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
