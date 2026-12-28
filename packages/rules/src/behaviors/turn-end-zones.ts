import type { CardScript } from "@open-poke-dojo/engine";

export const endZoneScripts: readonly CardScript[] = [
  {
    id: "std.active-end-mill-five",
    onHostTurnEnd: ({ s, seat, host }) => s.current === seat && host === s.players[seat].active,
    effectExecute({ s, seat, ops, result }) {
      const cards = s.players[seat].deck.slice(0, 5);
      ops.flow.complete(result(ops.zones.move({ seat, from: "deck", to: "discard", cards })));
    },
  },
  {
    id: "std.end-refill-eight",
    onHostTurnEnd: ({ s, seat }) =>
      s.current === seat && s.players[seat].hand.length < 8 && !!s.players[seat].deck.length,
    effectPrompt: ({ s, seat, prompt }) =>
      s.players[seat].hand.length < 8 && s.players[seat].deck.length
        ? prompt.choose({ values: [0, 1], reason: "optional_draw" })
        : null,
    effectExecute({ s, seat, ops, result, answer }) {
      const count =
        answer?.kind === "option" && answer.option
          ? Math.max(0, 8 - s.players[seat].hand.length)
          : 0;
      ops.flow.complete(result(count ? ops.zones.draw(seat, count) : 0));
    },
  },
];
