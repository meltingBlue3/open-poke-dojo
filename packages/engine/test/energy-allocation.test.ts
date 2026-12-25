import { describe, expect, it } from "vitest";
import {
  allocationLimit,
  energyAllocation,
  energyTargets,
  feasibleEnergy,
  fitsCardSelection,
} from "../src/choices/selection.js";
import type { PlayerPrompt } from "../src/state/model.js";

function enumerate(graph: number[][], used: number[] = []): number[][] {
  if (!graph.length) return [used];
  return graph[0]!.flatMap((host) =>
    used.includes(host) ? [] : enumerate(graph.slice(1), [...used, host]),
  );
}

describe("energy allocation contract", () => {
  it("matches brute-force allocation for every three-card, three-host graph", () => {
    for (let bits = 0; bits < 512; bits++) {
      const graph = [0, 1, 2].map((i) => [0, 1, 2].filter((slot) => bits & (1 << (3 * i + slot))));
      const assignments = enumerate(graph);
      expect(feasibleEnergy(graph, "distinct")).toBe(assignments.length > 0);
      expect(energyTargets(graph, "distinct")).toEqual([
        ...new Set(assignments.map((row) => row[0])),
      ]);
      let best = 0;
      for (let mask = 0; mask < 8; mask++) {
        const selected = graph.filter((_, i) => mask & (1 << i));
        if (enumerate(selected).length) best = Math.max(best, selected.length);
      }
      expect(allocationLimit(graph, "distinct", ["a", "b", "c"])).toBe(best);
    }
  });
  it("rejects mixed-host and non-extendable selections with the same projected prompt", () => {
    const refs = ["a", "b", "c"];
    const prompt: PlayerPrompt = {
      kind: "select_cards",
      seat: "A",
      generation: 1,
      min: 2,
      max: 2,
      options: refs,
      energyAllocation: energyAllocation("same", refs, [[0], [1], [1]]),
    };
    expect(fitsCardSelection(prompt, ["a"], true)).toBe(false);
    expect(fitsCardSelection(prompt, ["a", "b"])).toBe(false);
    expect(fitsCardSelection(prompt, ["b"], true)).toBe(true);
    expect(fitsCardSelection(prompt, ["b", "c"])).toBe(true);
    expect(allocationLimit([[0], [0], [0, 1]], "same", ["x", "x", "y"])).toBe(2);
  });
});
