import { expect, test } from "vitest";
import { fitsCardSelection } from "../src/choices/selection.js";
import type { PlayerPrompt } from "../src/state/model.js";

// Independent exhaustive oracle: assign one of three hosts to every selected card.
function solutions(rows: number[][], mode: "same" | "distinct"): boolean {
  const walk = (assigned: number[]): boolean => {
    if (assigned.length === rows.length) return true;
    return rows[assigned.length]!.some(
      (host) =>
        (mode === "same" ? assigned.every((x) => x === host) : !assigned.includes(host)) &&
        walk([...assigned, host]),
    );
  };
  return walk([]);
}

test("projected energy selection equals exhaustive assignment for every 3x3 eligibility graph", () => {
  for (let mask = 0; mask < 512; mask++) {
    const rows = Array.from({ length: 3 }, (_, card) =>
      [0, 1, 2].filter((host) => mask & (1 << (3 * card + host))),
    );
    const refs = ["a", "b", "c"];
    for (const mode of ["same", "distinct"] as const) {
      const p: PlayerPrompt = {
        kind: "select_cards",
        seat: "A",
        generation: 1,
        max: 3,
        min: 0,
        options: refs,
        energyAllocation: { mode, hosts: refs.map((ref, i) => ({ ref, slots: rows[i]! })) },
      };
      for (let subset = 0; subset < 8; subset++) {
        const chosen = refs.filter((_, i) => subset & (1 << i));
        const expected = solutions(
          rows.filter((_, i) => subset & (1 << i)),
          mode,
        );
        expect(fitsCardSelection(p, chosen)).toBe(expected);
        expect(fitsCardSelection(p, chosen, true)).toBe(expected);
      }
    }
  }
});
