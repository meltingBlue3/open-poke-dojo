import type { CardBehavior } from "../types.js";
export const rewrite = Object.freeze<CardBehavior>({
  id: "rewrite",
  rewriteCard(_s, _seat, def) {
    if (def.category !== "trainer" || def.subtype !== "supporter") return def;
    return {
      ...def,
      requires: "deck",
      effect: [
        { kind: "draw_cards", count: 1 },
        { kind: "pause" },
        { kind: "draw_cards", count: 2 },
      ],
    };
  },
});
