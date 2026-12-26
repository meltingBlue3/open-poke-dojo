import { definition } from "../../state/board.js";
import type { CardBehavior } from "../types.js";
export const festival = Object.freeze<CardBehavior>({
  id: "festival",
  canAttackAgain(s) {
    return !!s.stadium && !!definition(s, s.stadium.card).festivalGrounds;
  },
});
