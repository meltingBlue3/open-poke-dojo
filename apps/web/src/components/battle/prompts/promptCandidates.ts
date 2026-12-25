import type { PlayerPrompt, SeatId } from "@open-poke-dojo/engine";
import type { BattlePlayerView } from "../logic/models";
import type { CardSearchCandidate } from "./CardSearchPromptModal";

export function getPromptCandidates(
  prompt: PlayerPrompt,
  seat: SeatId,
  selfPlayer: BattlePlayerView,
): CardSearchCandidate[] {
  return prompt.zone === "hand" && !prompt.candidates
    ? []
    : prompt.candidates
      ? prompt.candidates.map((c) => ({
          searchRef: c.searchRef,
          print: c.print,
          caption: c.owner
            ? `${c.owner === seat ? "我方" : "对手"} · ${c.host === undefined ? "竞技场" : c.host === 0 ? "战斗场" : "备战 " + c.host}`
            : c.units
              ? `${c.units} 个能量`
              : "",
          fallbackLabel: `卡牌 #${c.print}`,
        }))
      : prompt.options.map((opt) => {
          const refStr = String(opt);
          const trailingIdx = Number(refStr.split("-").at(-1));
          let resolvedPrint: number | null = null;
          if (Number.isSafeInteger(trailingIdx) && trailingIdx >= 0) {
            if (prompt.zone === "discard") {
              resolvedPrint = selfPlayer.discard[trailingIdx] ?? null;
            } else if (prompt.zone === "bench") {
              const mon = selfPlayer.bench[trailingIdx];
              resolvedPrint = mon && !("faceDown" in mon) ? mon.print : null;
            }
          }
          return {
            searchRef: refStr,
            print: resolvedPrint,
            fallbackLabel: `${prompt.zone === "discard" ? "弃牌区" : "备战区"} #${trailingIdx + 1}`,
          };
        });
}
