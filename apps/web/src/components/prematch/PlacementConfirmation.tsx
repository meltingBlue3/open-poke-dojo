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
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        gap: 10,
        flexWrap: "wrap",
      }}
    >
      <span style={{ fontSize: 12.5, color: "var(--ink2)", fontWeight: 600 }}>
        {prompt.kind === "placement"
          ? selectedActiveRef
            ? `已选定战斗场，已选 ${selectedBenchRefs.length} 只备战宝可梦`
            : "请点击金色高亮的基础宝可梦作为战斗宝可梦"
          : `已选择 ${selectedBenchRefs.length} 只补充备战宝可梦`}
      </span>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        {prompt.kind === "placement" && prompt.canDecline && (
          <button
            type="button"
            data-testid="decline-placement-btn"
            onClick={() =>
              void dispatchBattleDecision(seat, {
                kind: "placement",
                active: "",
                bench: [],
              })
            }
            style={{
              border: "1.5px solid var(--coral)",
              borderRadius: 13,
              padding: "11px 16px",
              backgroundColor: "#fff1f2",
              color: "var(--coral-d)",
              fontSize: 13.5,
              fontWeight: 800,
              cursor: "pointer",
            }}
          >
            放弃特许并重抽
          </button>
        )}
        <button
          type="button"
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
          style={{
            border: "none",
            borderRadius: 13,
            padding: "11px 22px",
            backgroundColor:
              prompt.kind === "supplement" || canConfirmPlacement ? "var(--yellow)" : "var(--line)",
            color:
              prompt.kind === "supplement" || canConfirmPlacement ? "var(--navy)" : "var(--ink3)",
            fontSize: 14,
            fontWeight: 900,
            cursor: prompt.kind === "supplement" || canConfirmPlacement ? "pointer" : "not-allowed",
            display: "inline-flex",
            alignItems: "center",
            gap: 6,
          }}
        >
          <UiIcon name="check" size={16} />
          确认布阵
        </button>
      </div>
    </div>
  );
}
