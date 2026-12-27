import { definition, pokemon, type CardScript } from "@open-poke-dojo/engine";

/** Check filtered own-bench availability prior to declaring a manual ability. */
export const boardSwitchGateScripts: readonly CardScript[] = [
  {
    id: "std.require-other-same-type-bench",
    canExecuteEffect(s, seat, source) {
      const origin = source === undefined ? undefined : definition(s, source);
      if (origin?.category !== "pokemon" || !s.players[seat].active) return false;
      return s.players[seat].bench.some((host) => {
        const candidate = pokemon(s, host);
        return candidate.attribute === origin.attribute && candidate.name !== origin.name;
      });
    },
    effectExecute({ ops, result }) {
      ops.flow.complete(result(0));
    },
  },
];
