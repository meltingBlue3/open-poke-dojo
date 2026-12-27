import { pokemon, type CardScript } from "@open-poke-dojo/engine";

/** Suppress damaged opponents, not the distinct Pokémon ex rule-box class. */
export const damageSuppressionScripts: readonly CardScript[] = [
  {
    id: "std.suppress-damaged-opponents-excluded",
    onQuerySuppression({ s, seat, host, target, targetSeat }) {
      return (
        host === s.players[seat].active &&
        targetSeat !== seat &&
        target.damageCounters > 0 &&
        !pokemon(s, target).ruleTags?.includes("ex")
      );
    },
  },
];
