import { usePreMatchState } from "../components/prematch/usePreMatchState";
import { preparePreMatch } from "../components/prematch/usePreMatchState";
import { PreMatchHeader } from "../components/prematch/PreMatchHeader";
import { PreMatchNotices } from "../components/prematch/PreMatchNotices";
import { PreMatchRpsStage } from "../components/prematch/PreMatchRpsStage";
import { PreMatchOrderStage } from "../components/prematch/PreMatchOrderStage";
import { PreMatchBonusStage } from "../components/prematch/PreMatchBonusStage";
import { PreMatchWaiting } from "../components/prematch/PreMatchWaiting";
import { PreMatchPlacementStage } from "../components/prematch/PreMatchPlacementStage";

export function PreMatchScreen() {
  const draft = usePreMatchState();
  const { activeMatch, env, setRoute } = draft;
  if (!activeMatch || !env) {
    return (
      <div style={{ padding: 32, textAlign: "center" }}>
        <p>当前没有进行中的赛前准备。</p>
        <button type="button" onClick={() => setRoute("play")}>
          返回对战大厅
        </button>
      </div>
    );
  }
  const model = preparePreMatch({ ...draft, activeMatch, env });
  const { isMobile, prompt, playmat } = model;
  return (
    <div
      data-testid="prematch-screen"
      style={{
        minHeight: "100dvh",
        width: "100%",
        background: `radial-gradient(#ffffff48 1.5px,transparent 1.6px) 0 0/20px 20px, ${playmat.opponentGradient} top/100% 44% no-repeat, ${playmat.playerGradient}`,
        color: playmat.textColor,
        display: "flex",
        flexDirection: "column",
        paddingBottom: "env(safe-area-inset-bottom, 0px)",
      }}
    >
      <PreMatchHeader model={model} />
      {/* Main Pre-Match Stage */}
      <div
        style={{
          flex: 1,
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          padding: isMobile ? 14 : 24,
          gap: 16,
          color: playmat.textColor,
        }}
      >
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
