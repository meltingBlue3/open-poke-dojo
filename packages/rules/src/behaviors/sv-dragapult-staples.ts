import {
  Energy,
  lostOnLastOpponentTurn,
  other,
  pokemon,
  remainingHP,
  remainingPrizes,
  type CardScript,
} from "@open-poke-dojo/engine";

export const dragapultStaples: readonly CardScript[] = [
  {
    id: "rules.unfair-stamp",
    canExecuteEffect: (s, seat) => lostOnLastOpponentTurn(s, seat),
    effectExecute({ s, seat, ops, result }) {
      const rival = other(seat);
      for (const player of [seat, rival]) {
        ops.zones.move({
          seat: player,
          from: "hand",
          to: "deck",
          cards: [...s.players[player].hand],
          position: "bottom",
          reveal: "none",
        });
        ops.flow.shuffle(player, "deck");
      }
      const n = ops.zones.draw(seat, 5) + ops.zones.draw(rival, 2);
      ops.flow.complete(result(n));
    },
  },
  {
    id: "rules.rescue-board",
    onQueryRetreatCost({ s, host, target }) {
      if (!host || host !== target) return 0;
      return remainingHP(s, host) <= 30 ? -99 : -1;
    },
  },
  {
    id: "rules.defiance-band",
    onQueryDamage({ s, seat, host, user, defender, step }) {
      const opponent = s.players[other(seat)];
      if (
        step === "D2" &&
        host === user &&
        defender === opponent.active &&
        remainingPrizes(s.players[seat]) > remainingPrizes(opponent)
      )
        return { delta: 30 };
    },
  },
  {
    id: "rules.pokemon-league-headquarters",
    onQueryAttackCost: ({ s, user, cost }) =>
      pokemon(s, user).basic ? [...cost, Energy.Colorless] : undefined,
  },
];
