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
      let n = 0;
      for (const id of targets)
        if (!ops.board.leavePlay({ seat: rival, id }, "deck_bottom").blocked) n++;
      if (n) ops.flow.shuffle(rival);
      ops.flow.complete(result(n));
    },
  },
  {
    id: "std.return-attacker-before-search",
    effectExecute({ s, seat, ops, result }) {
      const host = s.players[seat].active;
      const n = host
        ? Number(!ops.board.leavePlay({ seat, id: host.id }, "deck_bottom").blocked)
        : 0;
      ops.flow.complete(result(n));
    },
  },
];
