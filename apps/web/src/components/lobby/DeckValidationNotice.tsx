import { UiIcon } from "@open-poke-dojo/ui";
import type { DeckDetailModel } from "./useLobbyState";

export function DeckValidationNotice({ model }: { model: DeckDetailModel }) {
  const { inspectedLegality, inspectedBreakdown } = model;
  if (inspectedLegality.legal) return null;
  return (
    <div data-testid="deck-validation-banner" className="lobby-validation-banner is-illegal">
      <div className="lobby-validation-reasons">
        <div className="lobby-validation-row">
          <UiIcon name="lock" size={15} />
          {inspectedBreakdown.total < 60
            ? `未满 60 张草稿（${inspectedBreakdown.total}/60）`
            : "当前赛制锁定出战"}
        </div>
        {inspectedLegality.reasons.map((reason) => (
          <div key={reason} className="lobby-validation-reason">
            • {reason}
          </div>
        ))}
      </div>
    </div>
  );
}
