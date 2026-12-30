import { UiIcon } from "@open-poke-dojo/ui";
import type { AddCardCheck } from "../../utils/deckBuilderUtils";
import type { BuilderModel } from "./useDeckBuilderState";

export function BuilderCardControls({
  source,
  printId,
  name,
  count,
  addCheck,
  adjustCard,
}: {
  source: "deck" | "catalog";
  printId: string;
  name: string;
  count: number;
  addCheck: AddCardCheck;
  adjustCard: BuilderModel["adjustCard"];
}) {
  const inDeck = count > 0;
  const catalog = source === "catalog";
  return (
    <>
      <span className="builder-card-zoom" aria-hidden="true">
        <UiIcon name="search" size={13} />
      </span>
      <div className={inDeck ? "builder-card-stepper" : "builder-card-stepper is-empty"}>
        {inDeck && (
          <>
            <button
              type="button"
              aria-label={`减少 ${name}`}
              data-testid={`${source}-dec-${printId}`}
              onClick={() => void adjustCard(printId, -1)}
            >
              <UiIcon name="minus" size={14} />
            </button>
            <span data-testid={`${source}-count-${printId}`}>{count}</span>
          </>
        )}
        <button
          type="button"
          aria-label={`${catalog ? "添加" : "增加"} ${name}`}
          title={addCheck.allowed ? "增加 1 张" : addCheck.reason}
          disabled={!addCheck.allowed}
          data-testid={`${catalog ? "catalog-add" : "deck-inc"}-${printId}`}
          onClick={() => void adjustCard(printId, 1)}
        >
          <UiIcon name="plus" size={14} />
        </button>
      </div>
    </>
  );
}
