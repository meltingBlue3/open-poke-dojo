import {
  board,
  definition,
  lostOnLastOpponentTurn,
  other,
  pokemon,
  queryEffectiveAbilities,
  type CardScript,
} from "@open-poke-dojo/engine";

export const standardAxisScripts: readonly CardScript[] = [
  {
    id: "std.require-nonempty-deck",
    canExecuteEffect: (s, seat) => s.players[seat].deck.length > 0,
    effectExecute({ ops, result }) {
      ops.flow.complete(result(0));
    },
  },
  {
    id: "std.discard-energy-refill-six",
    manualEffect({ s, seat }) {
      const { hand, deck } = s.players[seat];
      // The payment creates room even when the player starts with six cards.
      if (
        deck.length &&
        hand.length <= 6 &&
        hand.some((c) => definition(s, c).category === "energy")
      )
        return [
          { kind: "pay_discard_cost", filter: "energy", count: 1 },
          { kind: "draw_cards", count: { untilHand: 6 } },
        ];
    },
  },
  {
    id: "std.rival-ability-count-50",
    onQueryDamage({ s, seat, zone, step }) {
      if (zone === "attack" && step === "D1")
        return {
          delta:
            50 *
            board(s.players[other(seat)]).filter((h) => queryEffectiveAbilities(s, h).length)
              .length,
        };
    },
  },
  {
    id: "std.active-ability-bonus-50",
    onQueryDamage({ s, seat, host, user, defender, step }) {
      if (
        step === "D2" &&
        host === user &&
        defender === s.players[other(seat)].active &&
        queryEffectiveAbilities(s, defender).length
      )
        return { delta: 50 };
    },
  },
  {
    id: "std.evolved-from-gimmighoul-90",
    onQueryDamage({ s, user, zone, step }) {
      if (zone !== "attack" || step !== "D1" || user.lastEvolvedTurn !== s.turn) return;
      const prior = user.layers.at(-2);
      if (prior && definition(s, prior.card).name === "索财灵") return { delta: 90 };
    },
  },
  {
    id: "std.paralyze-after-attack-knockout",
    effectExecute({ s, seat, ops, result }) {
      if (lostOnLastOpponentTurn(s, seat, { byAttackDamage: true }))
        ops.flow.pushSubFrame([
          { kind: "condition", side: "opponent", spec: { kind: "paralysis" } },
        ]);
      else ops.flow.complete(result(0));
    },
  },
  {
    id: "std.cynthia-bench-counters",
    onQueryDamage({ s, seat, zone, step }) {
      if (zone !== "attack" || step !== "D1") return;
      const hosts = s.players[seat].bench.filter((h) => pokemon(s, h).name.startsWith("竹兰的"));
      return { delta: 10 * hosts.reduce((n, h) => n + h.damageCounters, 0) };
    },
  },
];
