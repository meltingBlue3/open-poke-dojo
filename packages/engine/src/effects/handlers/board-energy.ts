import { combatOps, flowOps } from "../operations.js";
import { board, top } from "../../state/queries.js";
import { defineHandler } from "./types.js";
import { cardPrompt } from "./shared.js";

export const heal = defineHandler("heal", {
  prompt({ s, seat, generation, base }, n) {
    if (n.target !== "bench") return null;
    const bench = s.players[seat].bench;
    const count = Math.min(bench.length, n.count!);
    if (!count) return null;
    const candidates = bench.map((host, i) => ({
      searchRef: ["bench", seat, generation, i].join("-"),
      print: s.instances[top(host)]!.printId,
      owner: seat,
      host: i + 1,
    }));
    return cardPrompt(
      base,
      "bench",
      "heal_bench",
      candidates.map((c) => c.searchRef),
      count,
      { candidates },
    );
  },
  execute({ tx, s, seat, frame, answer: d, result }, n) {
    const amount = n.amount === "all" ? undefined : n.amount;
    if (n.target === "own_board")
      return flowOps.complete(tx, result(combatOps.healTeam(tx, amount)));
    if (n.target === "active") {
      combatOps.heal(tx, amount);
      return flowOps.complete(tx, result(1));
    }
    if (n.target === "source") {
      const source = board(s.players[seat]).find((host) => top(host) === frame.sourceCards[0]);
      return flowOps.complete(tx, result(source ? combatOps.heal(tx, amount, source) : 0));
    }
    const indices =
      d?.kind === "select_cards" ? d.cards.map((ref) => Number(ref.split("-").at(-1))) : [];
    const healed = combatOps.healBench(tx, indices);
    flowOps.complete(tx, result(healed, { blocked: healed < indices.length }));
  },
});
