import { UiIcon } from "@open-poke-dojo/ui";
import type { BuilderModel } from "./useDeckBuilderState";

export function BuilderUnavailableBox({ model }: { model: BuilderModel }) {
  const { grouped, removeCard } = model;
  if (grouped.unavailable.length === 0) return null;
  return (
    <div className="builder-unavailable-box" role="region" aria-label="当前赛制不可用卡牌">
      <div className="builder-section-hd is-danger">
        <span>当前赛制不可用（{grouped.unavailable.reduce((s, e) => s + e.count, 0)}）</span>
      </div>
      <div className="builder-unavailable-list">
        {grouped.unavailable.map(({ printId, count }) => (
          <div
            key={printId}
            className="builder-unavailable-item"
            data-testid={`deck-unavailable-${printId}`}
          >
            <span>
              印刷 #{printId} ×{count} · 请移除不可用牌
            </span>
            <button
              type="button"
              className="btn btn-line btn-xs"
              data-testid={`deck-remove-unavailable-${printId}`}
              aria-label={`移除不可用卡牌 #${printId}`}
              onClick={() => removeCard(printId)}
            >
              <UiIcon name="trash" size={12} />
              移除
            </button>
          </div>
        ))}
      </div>
    </div>
  );
}
