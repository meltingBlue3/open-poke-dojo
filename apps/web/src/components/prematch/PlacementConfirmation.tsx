import { UiIcon } from "@open-poke-dojo/ui";
import type { PreMatchModel } from "./usePreMatchState";

export function PlacementConfirmation({
  model,
}: {
  model: PreMatchModel & { prompt: NonNullable<PreMatchModel["prompt"]> };
}) {
  const {
    dispatchBattleDecision,
    selectedActiveRef,
    selectedBenchRefs,
    seat,
    prompt,
    canConfirmPlacement,
  } = model;
  return (
    <div className="pm-confirm-bar">
      <span className="pm-confirm-hint">
        {prompt.kind === "placement"
          ? selectedActiveRef
            ? `已选定战斗场，已选 ${selectedBenchRefs.length} 只备战宝可梦`
            : "请点击金色高亮的基础宝可梦作为战斗宝可梦"
          : `已选择 ${selectedBenchRefs.length} 只补充备战宝可梦`}
      </span>
      <div className="pm-confirm-actions">
        {prompt.kind === "placement" && prompt.canDecline && (
          <button
            type="button"
            className="pm-decline-btn"
            data-testid="decline-placement-btn"
            onClick={() =>
              void dispatchBattleDecision(seat, {
                kind: "placement",
                active: "",
                bench: [],
              })
            }
          >
            放弃特许并重抽
          </button>
        )}
        <button
          type="button"
          className="pm-confirm-btn"
          data-testid="confirm-placement-btn"
          disabled={prompt.kind === "placement" && !canConfirmPlacement}
          onClick={() => {
            if (prompt.kind === "placement") {
              void dispatchBattleDecision(seat, {
                kind: "placement",
                active: selectedActiveRef,
                bench: selectedBenchRefs,
              });
            } else {
              void dispatchBattleDecision(seat, {
                kind: "supplement",
                bench: selectedBenchRefs,
              });
            }
          }}
        >
          <UiIcon name="check" size={16} />
          确认布阵
        </button>
      </div>
    </div>
  );
}
