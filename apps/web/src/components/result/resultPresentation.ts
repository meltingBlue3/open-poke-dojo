import type { DojoStoreState } from "../../services/store/types";

function outcomeTitle(
  winner: "A" | "B" | "draw",
  solo: boolean,
  watching: boolean,
  won: boolean,
  ai: boolean,
  deck: string,
) {
  if (winner === "draw") return solo ? "双边试牌平局" : "平局结束";
  if (solo || watching) return `席位 ${winner} · ${deck} 胜出`;
  if (won) return "切磋胜出";
  return ai ? "完成练习对局" : "对局落败";
}
type ResultContext = {
  lastResult: NonNullable<DojoStoreState["lastResult"]>;
  lastResultRole: DojoStoreState["lastResultRole"];
  lastResultMeta: DojoStoreState["lastResultMeta"];
  activeMatch: DojoStoreState["activeMatch"];
};
function matchMetadata({ lastResult, lastResultMeta, activeMatch }: ResultContext) {
  if (lastResultMeta?.matchId === lastResult.matchId) return lastResultMeta;
  return activeMatch?.matchId === lastResult.matchId ? activeMatch : null;
}
function resultSeats(meta: ReturnType<typeof matchMetadata>, solo: boolean) {
  const deckAName = meta?.deckAName ?? "席位 A";
  const deckBName = meta?.deckBName ?? "席位 B";
  const seatNames: [string, string] = solo
    ? [`A · ${deckAName}`, `B · ${deckBName}`]
    : [meta?.seatAName ?? "席位 A", meta?.seatBName ?? "席位 B"];
  return { deckAName, deckBName, seatNames };
}
export function resolveResultPresentation(params: ResultContext) {
  const { lastResult, lastResultRole } = params;
  const meta = matchMetadata(params);
  const isSpectatorResult = lastResultRole === "spectator";
  const mode = meta?.mode;
  const isSoloMirror = !isSpectatorResult && mode === "solo_mirror";
  const { deckAName, deckBName, seatNames } = resultSeats(meta, isSoloMirror);
  const { winner } = lastResult;
  const outcome =
    winner === "draw" || isSpectatorResult
      ? "neutral"
      : isSoloMirror || winner === lastResultRole
        ? "win"
        : "loss";
  const winnerName = winner === "A" ? deckAName : deckBName;
  const title = outcomeTitle(
    winner,
    isSoloMirror,
    isSpectatorResult,
    winner === lastResultRole,
    mode === "ai_practice",
    winnerName,
  );
  const { A, B } = lastResult.prizeScore;
  const scoreDisplay = !isSoloMirror && lastResultRole === "B" ? `${B} - ${A}` : `${A} - ${B}`;
  if (!isSoloMirror && lastResultRole === "B") seatNames.reverse();
  const modePill = isSpectatorResult ? "观战" : isSoloMirror ? "双边试牌" : "对局结算";

  return {
    isSpectatorResult,
    isSoloMirror,
    deckAName,
    deckBName,
    title,
    scoreDisplay,
    outcome,
    seatNames,
    modePill,
  };
}

export function resultReasonLabel(result: NonNullable<DojoStoreState["lastResult"]>) {
  const loser = result.winner === "A" ? "席位 B" : "席位 A";
  const reasons = {
    concede: loser + " 投降",
    timeout: result.winner === "draw" ? "双方计时均已用尽" : loser + " 计时用尽",
    deck_out: loser + " 回合开始时无法抽牌",
    prizes: "胜方已取完奖赏卡",
    empty_board: loser + " 场上已无宝可梦",
    both_conditions: "胜方取完奖赏卡，且对方场上已无宝可梦",
    simultaneous: "双方同时满足同等数量的胜利条件",
    ordinary: "满足对局胜利条件",
  };
  return result.reason ? reasons[result.reason] : "此历史记录未注明终局原因";
}
