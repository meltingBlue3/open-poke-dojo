import { other, pokemon, remainingPrizes, type CardScript } from "@open-poke-dojo/engine";
export const attacksAndReturns: readonly CardScript[] = [
  {
    id: "std.angelite",
    onQueryCanAttack: ({ s, seat, move }) =>
      s.players[seat].previousAttacks?.some((a) => a.name === move.name) ? false : undefined,
    effectPrompt({ s, seat, prompt }) {
      const rival = other(seat);
      return prompt.selectGroup({
        seat: rival,
        zone: "bench",
        count: Math.min(2, s.players[rival].bench.length),
        reason: "return_pokemon",
      });
    },
    effectExecute({ seat, answer, ops, result }) {
      const rival = other(seat);
      const n =
        answer?.kind === "entities"
          ? ops.board.returnGroupsToDeckBottom(rival, answer.entities)
          : 0;
      if (n) ops.flow.shuffle(rival);
      ops.flow.complete(result(n));
    },
  },
  {
    id: "std.rocket-mirror",
    effectPrompt: ({ seat, s, prompt }) =>
      prompt.selectEntities({
        seat,
        zone: "bench",
        reason: "move_counters",
        filter: (h) => pokemon(s, h).name.startsWith("火箭队的"),
      }),
    effectExecute({ seat, s, answer, ops, result }) {
      const rival = other(seat),
        target = s.players[rival].active;
      const from =
        answer?.kind === "entity" && s.players[seat].bench.find((h) => h.id === answer.entity);
      if (!target || !from || !from.damageCounters) return ops.flow.complete(result(0));
      const n = from.damageCounters;
      const { blocked } = ops.board.moveCounters(
        { seat, id: from.id },
        { seat: rival, id: target.id },
        n,
      );
      ops.flow.complete(result(blocked ? 0 : n, { blocked }));
    },
  },
  {
    id: "std.mutual-knockout",
    effectExecute({ seat, s, ops, result }) {
      let count = 0;
      for (const side of [other(seat), seat]) {
        const active = s.players[side].active;
        if (active && ops.board.knockOut({ seat: side, id: active.id })) count++;
      }
      ops.flow.complete(result(count));
    },
  },
  {
    id: "std.sea-tunnel",
    effectExecute({ seat, s, ops, result }) {
      const rival = other(seat);
      let n = 0;
      for (let i = 0; i < 3; i++) if (ops.flow.flipCoin("sea-tunnel")) n += 3;
      const cards = s.players[rival].deck.slice(0, n);
      ops.flow.complete(
        result(
          cards.length ? ops.zones.move({ seat: rival, from: "deck", to: "discard", cards }) : 0,
        ),
      );
    },
  },
  {
    id: "std.fickle-spitting",
    onQueryDamage({ step, s, seat }) {
      if (step === "D1" && ![3, 4].includes(remainingPrizes(s.players[other(seat)])))
        return { delta: -120 };
    },
  },
];
