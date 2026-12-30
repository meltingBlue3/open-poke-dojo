import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { it, expect } from "vitest";
import {
  advanceMatch,
  restoreMatch,
  createMatch,
  readMatch,
  handRefs,
  seats,
  checkInvariants,
} from "@open-poke-dojo/engine";
import { step, example, permutation, placement } from "../src/index.js";

it("resumes long redraws and loses on the very first T1 after drawing the last card in S5", () => {
  const c = example();
  const miss = permutation();
  [miss[0], miss[7]] = [7, 0];
  c.random = {
    version: "scripted-tape-v1",
    tape: [true, permutation(), miss, ...Array.from({ length: 46 }, permutation), miss],
  };
  let s = step(createMatch(c, DEFAULT_RULE_SCRIPTS).state, "A", { kind: "order", choice: "first" });
  s = step(s, "A", placement(s, "A"));
  for (const count of [16, 32]) {
    expect(s.next.type).toBe("auto_continue");
    expect(
      advanceMatch(
        s,
        {
          commandId: "missing",
          actorSeat: "system",
          payload: { type: "auto_continue" },
        } as Parameters<typeof advanceMatch>[1],
        DEFAULT_RULE_SCRIPTS,
      ).status,
    ).toBe("stale");
    expect(s.players.A.mulliganBonusMax).toBe(count);
    expect(restoreMatch(s, c, DEFAULT_RULE_SCRIPTS).status).toBe("restored");
    s = advanceMatch(
      s,
      {
        commandId: "resume-" + count,
        actorSeat: "system",
        expectedCommitVersion: s.commitVersion,
        payload: { type: "auto_continue" },
      },
      DEFAULT_RULE_SCRIPTS,
    ).state;
  }
  s = step(s, "B", placement(s, "B"));
  expect(s.players.A.mulliganBonusMax).toBe(47);
  s = step(s, "A", { kind: "bonus", count: 47 });
  s = step(s, "A", { kind: "supplement", bench: [] });
  expect(s.turn).toBe(1);
  expect(s.result).toEqual({ reason: "deck_out", winner: "B" });
  expect(restoreMatch(s, c, DEFAULT_RULE_SCRIPTS).status).toBe("restored");
});
it("K5 asks the next player first, then makes the promotion public", () => {
  const c = example();
  for (const seat of seats) c.decks[seat][2] = "cn:209";
  let s = step(createMatch(c, DEFAULT_RULE_SCRIPTS).state, "A", { kind: "order", choice: "first" });
  for (const seat of seats) s = step(s, seat, placement(s, seat, true));
  s = step(s, "A", { kind: "pass" });
  s = step(s, "B", { kind: "attach", target: 0, card: handRefs(s, "B")[0]! });
  // Inject simultaneous lethal counters at the checkpoint boundary. The verification move itself has no recoil.
  s.players.A.active!.damageCounters = 4;
  s.players.B.active!.damageCounters = 6;
  expect(checkInvariants(s, DEFAULT_RULE_SCRIPTS).some((e) => e.code === "I04")).toBe(true);
  s.window = "A5";
  expect(checkInvariants(s, DEFAULT_RULE_SCRIPTS).some((e) => e.code === "I04")).toBe(false);
  s.window = "M";
  s = step(s, "B", { kind: "attack", attack: "D0033" });
  for (const a of ["B", "A"] as const) s = step(s, a, { kind: "prize", slot: 0 });
  expect(readMatch(s, { role: "player", seat: "B" }, DEFAULT_RULE_SCRIPTS)).toMatchObject({
    prompt: null,
  });
  expect(readMatch(s, { role: "player", seat: "A" }, DEFAULT_RULE_SCRIPTS)).toMatchObject({
    prompt: { kind: "promote" },
  });
  s = step(s, "A", { kind: "promote", bench: 0 });
  expect(readMatch(s, { role: "player", seat: "B" }, DEFAULT_RULE_SCRIPTS)).toMatchObject({
    players: { A: { active: { print: "cn:209" } } },
    prompt: { kind: "promote" },
  });
  s = step(s, "B", { kind: "promote", bench: 0 });
  expect(s.turn).toBe(3);
});
it("places a Basic from hand in M and rotates references", () => {
  const c = example("A", true);
  let s = step(createMatch(c, DEFAULT_RULE_SCRIPTS).state, "A", { kind: "order", choice: "first" });
  for (const seat of seats) s = step(s, seat, placement(s, seat));
  const refs = handRefs(s, "A");
  s = step(s, "A", { kind: "play", card: refs[1]! });
  expect(s.players.A.bench).toHaveLength(1);
  expect(handRefs(s, "A")[0]).not.toBe(refs[0]);
});
