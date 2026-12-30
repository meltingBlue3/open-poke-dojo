import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { it, expect } from "vitest";
import {
  calculateDamage,
  matchEnergy,
  victory,
  createMatch,
  handRefs,
  shuffle,
  coin,
  xoshiro128ss,
  readMatch,
  legalActions,
  restoreMatch,
  type RandomSource,
  type DamageInput,
} from "@open-poke-dojo/engine";
import { validateDeck } from "@open-poke-dojo/rules";
import { example, permutation, step, placement, walkthrough } from "../src/index.js";
it("T17 checks every cell and its mirror", () => {
  const table = [
    ["continue", "B", "A", "draw"],
    ["A", "draw", "A", "A"],
    ["B", "B", "draw", "B"],
    ["draw", "B", "A", "draw"],
  ];
  table.forEach((row, i) =>
    row.forEach((result, j) => {
      const [P, Q, X, Y] = [!!(i & 1), !!(i & 2), !!(j & 1), !!(j & 2)] as const;
      expect(victory({ P, Q, X, Y })).toBe(result);
      expect(victory({ P: Q, Q: P, X: Y, Y: X })).toBe(
        result === "A" ? "B" : result === "B" ? "A" : result,
      );
    }),
  );
});
const cases: [DamageInput, (number | null)[]][] = [
  [{ base: 120, attacker: -20, weakness: 2, defender: -30 }, [120, 100, 200, null, 170, 170]],
  [
    { base: 50, bench: true, attacker: -20, weakness: 2, resistance: 30 },
    [50, 30, null, null, 30, 30],
  ],
  [{ base: 0, attacker: 20 }, [0, null, null, null, null, 0]],
  [{ base: 20, attacker: -20, weakness: 2 }, [20, 0, null, null, null, 0]],
  [{ base: 30, resistance: 30, defender: 10 }, [30, 30, null, 0, null, 0]],
  [{ base: 20, defender: -20 }, [20, 20, null, null, 0, 0]],
  [{ base: 20, prevented: true }, [20, 20, null, null, 20, 0]],
];
it.each(cases)("D1-D6 %j", (input, expected) => {
  const { D1, D2, D3, D4, D5, D6 } = calculateDamage(input);
  expect([D1, D2, D3, D4, D5, D6]).toEqual(expected);
});
it("backtracks without double spending", () => {
  expect(matchEnergy([11, 1], [[1], [2]])).toEqual([1, 0]);
  expect(matchEnergy([1, 2], [[1, 2]])).toBeNull();
});
it("checks deck limits and production shuffle cursor", () => {
  const c = example();
  expect(validateDeck(c.decks.A, c.content)).toBe(true);
  for (const d of [[], Array(60).fill(1), Array(60).fill(209), [999, ...c.decks.A.slice(1)]])
    expect(validateDeck(d, c.content)).toBe(false);
  const source: RandomSource = { version: "xoshiro128ss-v1", seed: [1, 2, 3, 4] };
  expect(xoshiro128ss([1, 2, 3, 4]).value).toBe(11520);
  const x = shuffle(source, "test", 60);
  expect(x).toEqual(shuffle(source, "test", 60));
  expect(x.next.cursor).toBe(59);
  expect(new Set(x.record.result as number[])).toEqual(new Set(permutation()));
  const y = coin(source, "flip", x.next);
  expect(y.next).toMatchObject({ cursor: 60, requests: 2 });
  expect(y.record).toMatchObject({ start: 59, end: 60, purpose: "flip" });
  expect(y.next).not.toHaveProperty("records");
  expect(x.next.cursor).toBe(59);
  expect(source.seed).toEqual([1, 2, 3, 4]);
});
it("T01 mutual redraw then two single redraws, keeper locks prizes before bonus", () => {
  const c = example();
  c.decks.B[13] = "cn:209";
  const miss = permutation();
  [miss[0], miss[12]] = [12, 0];
  c.random = {
    version: "scripted-tape-v1",
    tape: [true, miss, miss, permutation(), miss, permutation(), miss],
  };
  let s = step(createMatch(c, DEFAULT_RULE_SCRIPTS).state, "A", {
    kind: "order",
    choice: "second",
  });
  expect(s.players.B.mulliganBonusMax).toBe(0);
  expect(handRefs(s, "B")[0]).toBe("B-2-0");
  s = step(s, "B", placement(s, "B"));
  expect(s.players.B.prizes).toHaveLength(6);
  expect(s.players.B.mulliganBonusMax).toBe(2);
  expect(readMatch(s, { role: "player", seat: "A" }, DEFAULT_RULE_SCRIPTS)).toMatchObject({
    players: { B: { active: { faceDown: true }, hand: null } },
  });
  s = step(s, "A", placement(s, "A"));
  s = step(s, "B", { kind: "bonus", count: 2 });
  s = step(s, "B", { kind: "supplement", bench: [handRefs(s, "B")[6]!] });
  expect(s.current).toBe("B");
  expect(s.players.B.bench.length).toBe(1);
  expect(restoreMatch(s, c, DEFAULT_RULE_SCRIPTS).status).toBe("restored");
});
it("retreat discards the selected energy and clears status", () => {
  const s = walkthrough("A", true)[4]!;
  s.players.A.active!.conditions.burn = {
    id: "condition:test-burn",
    source: "test",
    counters: 2,
  };
  const n = step(s, "A", { kind: "retreat", bench: 0, discard: [0] });
  expect(n.players.A.discard).toEqual(["A:1"]);
  expect(n.players.A.bench[0]!.conditions.burn).toBeNull();
  expect(legalActions(n, "A", DEFAULT_RULE_SCRIPTS).some((a) => a.kind === "retreat")).toBe(false);
});
it("T04 only loses on the next forced draw", () => {
  let s = walkthrough()[3]!;
  while (s.players.A.deck.length) s = step(s, s.current, { kind: "pass" });
  expect(s.turn).toBe(93);
  expect(s.result).toBeNull();
  s = step(s, "A", { kind: "pass" });
  expect(s.result).toBeNull();
  s = step(s, "B", { kind: "pass" });
  expect(s.result).toEqual({ winner: "B", reason: "deck_out" });
  expect(s.turn).toBe(95);
});
