import { pokemon, type CardScript } from "@open-poke-dojo/engine";
import { parameters } from "./parameters.js";

const retreatFreeByPrefix: CardScript = {
  id: "std.retreat-free-by-name-prefix",
  validateParams: parameters({ prefix: (v) => typeof v === "string" && v.length > 0 }),
  // The query's max(0, ...) consumes the same non-persisted absorbing cost
  // used by std.free-retreat-with-lightning. Finite positive modifiers cannot override it.
  onQueryRetreatCost: ({ s, target, zone, params }) =>
    zone === "stadium" && pokemon(s, target).name.startsWith(String(params?.prefix))
      ? Number.NEGATIVE_INFINITY
      : 0,
};

export const stadiumRetreatScripts: readonly CardScript[] = [retreatFreeByPrefix];
