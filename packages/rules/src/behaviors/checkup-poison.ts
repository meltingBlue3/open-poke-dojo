import { Energy, pokemon, type CardScript } from "@open-poke-dojo/engine";

export const poisonScripts: readonly CardScript[] = [
  {
    id: "std.forested-poison",
    onCheckupStep: ({ step, target, s }) =>
      step === "poison" && pokemon(s, target).attribute !== Energy.Darkness
        ? { poisonCountersDelta: 2 }
        : undefined,
  },
  {
    id: "std.active-rival-poison",
    onCheckupStep: ({ step, seat, s, targetSeat, host }) =>
      step === "poison" && seat !== targetSeat && host === s.players[seat].active
        ? { poisonCountersDelta: 5 }
        : undefined,
  },
];
