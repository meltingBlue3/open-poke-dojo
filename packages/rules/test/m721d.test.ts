import { expect, test } from "vitest";
import { assertFrozenSourceEvidence, frozenSource } from "./helpers/frozen-source-evidence.js";
import { attach, check, dummy, hit, pick, prompt, source, testGame } from "./m71-fixture.js";
import { evolve, opening } from "./m710-fixture.js";

test.skipIf(!frozenSource)("GC-001671 has five distinct I prints", () =>
  assertFrozenSourceEvidence([
    {
      unique: ["cn:20096", "cn:20196", "cn:20223", "cn:20236", "cn:22360"],
      sha: "f15354bf8ed6ffa90a01fcde6c52ad25d96b7a81de67b3b8c977db2bc297da41",
    },
  ]),
);

test("Trade discards one to draw two once, Night Ace copies Reshiram with two Darkness", () => {
  const dark = source("GC-001790");
  const trade = { kind: "ability", target: 0, slot: "F0165" } as const;
  let hand = 0;
  const g = testGame(
    [source("GC-000131"), dummy, source("GC-000147"), source("GC-001671"), dark, dark, dark],
    [
      attach(dark),
      ...opening,
      evolve(source("GC-001671")),
      check((s, g) => {
        hand = s.players.A.hand.length;
        expect(g.actions()).not.toContainEqual({ kind: "attack", attack: "E0673" });
      }),
      { act: trade },
      pick(),
      check((s, g) => {
        expect(s.players.A.hand).toHaveLength(hand + 1);
        expect(s.players.A.discard).toHaveLength(1);
        expect(g.actions()).not.toContainEqual(trade);
      }),
      attach(dark),
      hit("E0673"),
      prompt((p) => {
        expect(p.options).toEqual(["1:E0891", "1:D1948"]);
        return { kind: "resolve", index: 1 };
      }),
    ],
    { bench: { A: [1, 2] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(17);
});
