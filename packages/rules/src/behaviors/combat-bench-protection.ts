import { type CardScript } from "@open-poke-dojo/engine";

const ownBenchedDamage: CardScript = {
  id: "std.protect-self-on-bench",
  onQueryDamage({ s, seat, host, defender, step }) {
    if (
      step === "D6" &&
      host === defender &&
      seat !== s.current &&
      s.players[seat].bench.includes(defender)
    )
      return { prevent: true };
  },
};
export const benchProtectionScripts: readonly CardScript[] = [ownBenchedDamage];
