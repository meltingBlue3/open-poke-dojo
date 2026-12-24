import type { SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import type { BattlePlayerView } from "./models";

export interface TurnQuotaItem {
  id: "attach" | "supporter" | "retreat";
  label: string;
  status: "available" | "used" | "blocked" | "inactive";
  title: string;
}

/**
 * Computes accurate once-per-turn quotas strictly from the player's public usage flags,
 * never conflating "no matching card in hand" with "quota already used".
 */
export function getTurnQuotaItems(
  selfPlayer: BattlePlayerView,
  view: BattleViewEnvelope["view"],
  seat: SeatId,
  isMyTurn: boolean,
  isMobile: boolean,
): TurnQuotaItem[] {
  const firstTurnRestricted = view.turn === 1 && view.firstPlayer === seat;

  const mk = (
    id: TurnQuotaItem["id"],
    full: string,
    short: string,
    used: boolean,
    blockedReason?: string,
    inactiveReason?: string,
  ): TurnQuotaItem => {
    const label = isMobile ? short : full;
    if (!isMyTurn && view.current !== seat) {
      return { id, label, status: "inactive", title: `${full}：当前为对手回合` };
    }
    if (used) {
      return { id, label, status: "used", title: `${full}：本回合额度已使用` };
    }
    if (blockedReason) {
      return { id, label, status: "blocked", title: `${full}：${blockedReason}` };
    }
    if (inactiveReason) {
      return { id, label, status: "inactive", title: `${full}：${inactiveReason}` };
    }
    return { id, label, status: "available", title: `${full}：本回合额度未使用` };
  };

  return [
    mk("attach", "附能", "能", Boolean(selfPlayer.attached)),
    mk(
      "supporter",
      "支援",
      "支",
      Boolean(selfPlayer.supporterUsed),
      firstTurnRestricted ? "先攻首回合不可使用支援者" : undefined,
    ),
    mk("retreat", "撤退", "退", Boolean(selfPlayer.retreated)),
  ];
}
