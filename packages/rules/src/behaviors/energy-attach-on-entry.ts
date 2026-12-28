import { Energy, type CardScript } from "@open-poke-dojo/engine";

export const onEntryGrass: CardScript = {
  id: "std.entry-attach-grass",
  didMoveToActive: ({ s, seat }) =>
    s.current === seat && s.players[seat].deck.length
      ? {
          kind: "effects",
          nodes: [
            {
              kind: "optional",
              nodes: [
                { kind: "attach_deck_energy", attribute: Energy.Grass, max: 3, toSource: true },
                { kind: "shuffle_deck" },
              ],
            },
          ],
        }
      : undefined,
};
