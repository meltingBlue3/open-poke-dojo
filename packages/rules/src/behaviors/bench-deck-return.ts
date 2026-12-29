import { other, type CardScript } from "@open-poke-dojo/engine";

export const groupedReturns: readonly CardScript[] = [
  {
    id: "std.keep-three-rival-bench",
    effectPrompt({ s, seat, prompt }) {
      const rival = other(seat);
      return s.players[rival].bench.length > 3
        ? prompt.selectGroup({ seat: rival, zone: "bench", count: 3, reason: "keep_bench" })
        : null;
    },
    effectExecute({ s, seat, answer, ops, result }) {
      if (answer?.kind !== "entities") return ops.flow.complete(result(0));
      const rival = other(seat);
      const targets = s.players[rival].bench
        .filter((h) => !answer.entities.includes(h.id))
        .map((h) => h.id);
      const n = ops.board.returnGroupsToDeckBottom(rival, targets);
      if (n) ops.flow.shuffle(rival);
      ops.flow.complete(result(n));
    },
  },
  {
    id: "std.return-attacker-before-search",
    effectExecute({ s, seat, ops, result }) {
      const host = s.players[seat].active;
      const n = host ? ops.board.returnGroupsToDeckBottom(seat, [host.id]) : 0;
      ops.flow.complete(result(n));
    },
  },
];
