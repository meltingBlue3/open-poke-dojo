import { definition, scriptId } from "@open-poke-dojo/engine";
import type { CardScript } from "@open-poke-dojo/engine";
export const festival = Object.freeze<CardScript>({
  id: "festival",
  canAttackAgain(s) {
    return !!s.stadium && scriptId(definition(s, s.stadium.card).script) === "stadium.festival";
  },
});
