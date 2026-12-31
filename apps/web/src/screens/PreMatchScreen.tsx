import type { CSSProperties } from "react";
import { battleSpeed } from "../hooks/battle/fx/timing";
import { usePreMatchState, preparePreMatch } from "../components/prematch/usePreMatchState";
import { PreMatchHeader } from "../components/prematch/PreMatchHeader";
import { PreMatchStepBar } from "../components/prematch/PreMatchStepBar";
import { PreMatchNotices } from "../components/prematch/PreMatchNotices";
import { PreMatchRpsStage } from "../components/prematch/PreMatchRpsStage";
import { PreMatchOrderStage } from "../components/prematch/PreMatchOrderStage";
import { PreMatchBonusStage } from "../components/prematch/PreMatchBonusStage";
import { PreMatchWaiting } from "../components/prematch/PreMatchWaiting";
import { PreMatchPlacementStage } from "../components/prematch/PreMatchPlacementStage";
import "../components/prematch/prematch.css";
import opening from "../components/prematch/opening.module.css";

export function PreMatchScreen() {
  const draft = usePreMatchState();
  const { activeMatch, env, setRoute } = draft;
  if (!activeMatch || !env) {
    return (
      <div className="prematch-empty">
        <p>当前没有进行中的赛前准备。</p>
        <button type="button" className="btn btn-navy btn-sm" onClick={() => setRoute("play")}>
          返回对战大厅
        </button>
      </div>
    );
  }
  const model = preparePreMatch({ ...draft, activeMatch, env });
  const { isMobile, prompt, playmat } = model;
  const themeVars = {
    "--fx-speed": battleSpeed(model.account.settings.animationSpeed),
    "--pm-opp-bg": playmat.opponentGradient,
    "--pm-self-bg": playmat.playerGradient,
    "--pm-text": playmat.textColor,
    "--pm-tint": playmat.surfaceTint,
  } as CSSProperties;

  return (
    <div
      data-testid="prematch-screen"
      data-mobile={isMobile ? "true" : "false"}
      data-playmat-tone={playmat.tone}
      data-anim={model.account.settings.animationSpeed}
      className={"prematch-screen " + opening.screen}
      style={themeVars}
    >
      <PreMatchHeader model={model} />
      <PreMatchStepBar model={model} />

      <div className="prematch-stage">
        <PreMatchNotices model={model} />

        {/* S0: Rock-Paper-Scissors (Granular Official Rules) */}
        {prompt?.kind === "rps" && <PreMatchRpsStage model={{ ...model, prompt }} />}

        {/* S1: Coin Flip & First/Second Order Selection */}
        {prompt?.kind === "order" && <PreMatchOrderStage model={{ ...model, prompt }} />}

        {/* S4: Opening 7-card Face-Down Active + Bench Placement */}
        {(prompt?.kind === "placement" || prompt?.kind === "supplement") && (
          <PreMatchPlacementStage model={{ ...model, prompt }} />
        )}

        {/* S5: Mulligan Bonus Draw Selection */}
        {prompt?.kind === "bonus" && <PreMatchBonusStage model={{ ...model, prompt }} />}

        {/* Waiting for other seat */}
        {!prompt && <PreMatchWaiting model={model} />}
      </div>
    </div>
  );
}
