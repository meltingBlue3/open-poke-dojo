import { pokemon, type CardScript } from "@open-poke-dojo/engine";
import { attribute, parameters } from "./parameters.js";

// The planner commits consumption only when D5 adopted this attachment's reduction.
export const typedReduction: CardScript = {
  id: "std.consume-typed-damage-reduction",
  validateParams: parameters({ attribute }),
  onQueryDamage({ s, params, zone, seat, host, step, user, defender }) {
    if (
      zone === "attachment" &&
      step === "D5" &&
      seat !== s.current &&
      host === defender &&
      pokemon(s, user).attribute === params?.attribute
    )
      return { delta: -60, consumeAttachment: true };
  },
};
