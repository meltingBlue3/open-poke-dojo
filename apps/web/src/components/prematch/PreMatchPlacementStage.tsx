import { TrainerAvatar } from "@open-poke-dojo/ui";
import type { PreMatchModel } from "./usePreMatchState";
import { PlacementPreview } from "./PlacementPreview";
import { PlacementHand } from "./PlacementHand";
import { PlacementConfirmation } from "./PlacementConfirmation";

export function PreMatchPlacementStage({
  model,
}: {
  model: PreMatchModel & { prompt: NonNullable<PreMatchModel["prompt"]> };
}) {
  const { isMobile, account, seat, prompt, view, oppPlayer, selfName, oppName } = model;
  return (
    <div
      data-testid="prematch-placement-panel"
      style={{
        width: "min(96vw, 880px)",
        backgroundColor: "rgba(255,255,255,0.92)",
        backdropFilter: "blur(10px)",
        color: "var(--navy)",
        borderRadius: isMobile ? 22 : 28,
        padding: isMobile ? 16 : 24,
        boxShadow: "0 18px 46px rgba(27,42,74,0.18)",
        display: "flex",
        flexDirection: "column",
        gap: 16,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          flexWrap: "wrap",
          gap: 8,
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <TrainerAvatar
            attribute={seat === "A" ? account.avatar : "psychic"}
            size={38}
            activeTurn
          />
          <div>
            <div style={{ fontSize: 12, fontWeight: 700, color: "var(--blue)" }}>
              {selfName} · {view.firstPlayer === seat ? "先攻" : "后攻"}
            </div>
            <h2 style={{ margin: 0, fontSize: isMobile ? 16 : 19, fontWeight: 900 }}>
              {prompt.kind === "placement"
                ? "选择 1 只基础宝可梦进入战斗场，并可选备战宝可梦"
                : "可将补充抽到的基础宝可梦放置到备战区"}
            </h2>
          </div>
        </div>
        <div style={{ fontSize: 12, fontWeight: 700, color: "var(--ink2)" }}>
          对手 {oppName} 手牌 {oppPlayer.handCount} 张
        </div>
      </div>

      {/* Face-down Board Placement Preview */}
      <PlacementPreview model={model} />

      {/* 7-card Opening Hand */}
      <PlacementHand model={model} />

      {/* Confirm Placement Bar */}
      <PlacementConfirmation model={model} />
    </div>
  );
}
