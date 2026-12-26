import type { CardScript } from "@open-poke-dojo/engine";
export const rewrite = Object.freeze<CardScript>({
  id: "rewrite",
  rewriteCard(_s, _seat, def) {
    if (def.category !== "trainer" || def.subtype !== "supporter") return def;
    return {
      ...def,
      requires: "deck",
      effect: [
        { kind: "draw_cards", count: 1 },
        { kind: "behavior", id: "verify.pause" },
        { kind: "draw_cards", count: 2 },
      ],
    };
  },
});
