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
  const { account, seat, prompt, view, oppPlayer, selfName, oppName } = model;
  return (
    <div data-testid="prematch-placement-panel" className="pm-card pm-placement-panel">
      <div className="pm-placement-hd">
        <div className="pm-placement-actor">
          <TrainerAvatar
            attribute={seat === "A" ? account.avatar : "psychic"}
            size={38}
            activeTurn
          />
          <div>
            <div className="pm-placement-kicker">
              {selfName} · {view.firstPlayer === seat ? "先攻" : "后攻"}
            </div>
            <h2 className="pm-placement-title">
              {prompt.kind === "placement"
                ? "选择 1 只基础宝可梦进入战斗场，并可选备战宝可梦"
                : "可将补充抽到的基础宝可梦放置到备战区"}
            </h2>
          </div>
        </div>
        <div className="pm-placement-opp">
          对手 {oppName} 手牌 {oppPlayer.handCount} 张
        </div>
      </div>

      <PlacementPreview model={model} />
      <PlacementHand key={`${model.prompt.seat}-${model.prompt.generation}`} model={model} />
      <PlacementConfirmation model={model} />
    </div>
  );
}
