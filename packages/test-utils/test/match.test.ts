import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { describe, it, expect } from "vitest";
import {
  advanceMatch,
  clone,
  readMatch,
  restoreMatch,
  replayMatch,
  remainingHP,
  seats,
  handRefs,
  checkInvariants,
  type MatchState,
} from "@open-poke-dojo/engine";
import { example, command, placement, walkthrough, step } from "../src/index.js";
const states = walkthrough();
const final = states[12]!,
  pending = states[11]!;
describe("Example 8", () => {
  it("reconciles the entire six-turn ledger", () => {
    const { events, players } = final;
    const windows = events.filter((e) => e.type === "window");
    for (const [window, count] of Object.entries({
      T0: 6,
      T1: 6,
      Z: 5,
      C: 5,
      A1: 5,
      A2: 5,
      A3: 5,
      A4: 5,
      A5: 5,
      A6: 5,
      A7: 5,
      H: 1,
    }))
      expect(windows.filter((e) => e.window === window)).toHaveLength(count);
    expect(
      events
        .filter((e) => e.type === "draw" && e.source === "T1")
        .map((e) => e.type === "draw" && e.card),
    ).toEqual(["A:13", "B:13", "A:14", "B:14", "A:15", "B:15"]);
    for (const [type, n] of Object.entries({
      attach: 2,
      attack: 5,
      damage: 5,
      knockout: 1,
      prize: 1,
      result: 1,
    }))
      expect(events.filter((e) => e.type === type)).toHaveLength(n);
    expect(events.filter((e) => e.type === "damage").map((e) => [e.trace.D6, e.remaining])).toEqual(
      [
        [20, 40],
        [20, 40],
        [20, 20],
        [20, 20],
        [20, 0],
      ],
    );
    expect(
      events.filter((e) => e.type === "attach").map((e) => e.type === "attach" && e.card),
    ).toEqual(["A:1", "B:1"]);
    expect(
      [4, 6, 7, 8, 9, 10].map((i, turnIndex) => {
        const s = states[i]!;
        const damage = states[i + 1]!.events.slice(s.events.length).find(
          (e) => e.type === "damage",
        );
        expect(!!damage).toBe(turnIndex > 0);
        return seats.flatMap((a) => {
          const p = s.players[a];
          return [
            p.hand.length,
            p.deck.length,
            damage?.seat === a ? damage.remaining : remainingHP(s, p.active!),
          ];
        });
      }),
    ).toEqual([
      [6, 46, 60, 6, 47, 60],
      [6, 46, 40, 6, 46, 60],
      [7, 45, 40, 6, 46, 40],
      [7, 45, 20, 7, 45, 40],
      [8, 44, 20, 7, 45, 20],
      [8, 44, 0, 8, 44, 20],
    ]);
    expect(
      seats.map((a) => {
        const p = players[a];
        return [
          p.deck.length,
          p.hand.length,
          p.prizes.filter((x) => x.card).length,
          Number(!!p.active),
          p.active?.attachments.length ?? 0,
          p.discard.length,
          p.personalTurns,
        ];
      }),
    ).toEqual([
      [44, 8, 6, 0, 0, 2, 3],
      [44, 9, 5, 1, 1, 0, 3],
    ]);
    expect(players.B.hand.at(-1)).toBe("B:7");
    expect(final.result?.winner).toBe("B");
    expect(final.turn).toBe(6);
    expect(final.random.cursor).toBe(3);
  });
  it("rejects illegal attacks, duplicate energy and unauthorized answers atomically", () => {
    for (const [i, seat] of [
      [4, "A"],
      [6, "B"],
      [11, "A"],
      [11, "spectator"],
    ] as const) {
      const s = states[i]!,
        before = clone(s);
      const r = advanceMatch(
        s,
        command(
          s,
          seat,
          i === 4
            ? { kind: "attack", attack: "D0033" }
            : i === 6
              ? { kind: "attach", target: 0, card: handRefs(s, "B")[0]! }
              : { kind: "prize", slot: 0 },
        ),
        DEFAULT_RULE_SCRIPTS,
      );
      expect(r).toMatchObject({ status: "rejected", events: [] });
      expect(r.state).toEqual(before);
      expect(s).toEqual(before);
    }
    const alt = step(pending, "B", { kind: "prize", slot: 1 });
    expect(alt.players.B.hand.at(-1)).toBe("B:8");
    expect(alt.players.B.prizes.slice(0, 2)).toEqual([
      { slot: 0, card: "B:7" },
      { slot: 1, card: null },
    ]);
  });
  it.each([1, 2, 4, 7, 11, 12])("cold restores and continues at commit %i", (i) => {
    const s = states[i]!;
    expect(clone(s)).toEqual(s);
    const r = restoreMatch(clone(s), example(), DEFAULT_RULE_SCRIPTS);
    if (r.status !== "restored") throw Error(JSON.stringify(r.errors));
    expect(r.state).toEqual(s);
    let recovered = r.state;
    for (const input of final.inputs.slice(i))
      recovered = advanceMatch(recovered, input, DEFAULT_RULE_SCRIPTS).state;
    expect(recovered).toEqual(final);
  });
  it("replays, diagnoses divergence, and deduplicates across terminal commits", () => {
    expect(replayMatch(example(), final.inputs, final, DEFAULT_RULE_SCRIPTS).status).toBe(
      "verified",
    );
    const bad = clone(final);
    bad.random.records[1]!.purpose = "wrong";
    expect(replayMatch(example(), final.inputs, bad, DEFAULT_RULE_SCRIPTS)).toMatchObject({
      status: "diverged",
      at: 1,
    });
    const attack = final.inputs[10]!;
    expect(advanceMatch(final, attack, DEFAULT_RULE_SCRIPTS)).toEqual({
      status: "idempotent_replay",
      events: [],
      receipt: final.receipts[10],
      state: final,
    });
    expect(
      advanceMatch(
        final,
        { ...command(final, "B", { kind: "pass" }), commandId: attack.commandId },
        DEFAULT_RULE_SCRIPTS,
      ).status,
    ).toBe("command_id_conflict");
  });
  it("keeps the sealed generation stable and hides private references", () => {
    const open = states[1]!,
      sealed = states[2]!;
    const input = command(open, "B", placement(open, "B"));
    expect(advanceMatch(sealed, input, DEFAULT_RULE_SCRIPTS).state.players).toEqual(
      states[3]!.players,
    );
    for (const role of ["spectator", "public_replay"] as const)
      expect(readMatch(open, { role }, DEFAULT_RULE_SCRIPTS)).toEqual(
        readMatch(sealed, { role }, DEFAULT_RULE_SCRIPTS),
      );
    for (const role of ["spectator", "public_replay", "player"] as const) {
      const v = readMatch(
        pending,
        role === "player" ? { role, seat: "A" } : { role },
        DEFAULT_RULE_SCRIPTS,
      );
      expect(v).toMatchObject({
        players: { B: { hand: null, prizes: Array(6).fill(true) } },
        prompt: null,
        actions: [],
      });
      expect(JSON.stringify(v)).not.toMatch(/[AB]:\d/);
    }
    expect(readMatch(pending, { role: "player", seat: "B" }, DEFAULT_RULE_SCRIPTS)).toMatchObject({
      prompt: { kind: "prize", options: [0, 1, 2, 3, 4, 5] },
    });
    expect(readMatch(pending, { role: "verifier" }, DEFAULT_RULE_SCRIPTS)).toEqual({
      role: "verifier",
      state: pending,
    });
  });
  it("promotes before V and supports mirrored seats", () => {
    const s = walkthrough("A", true).at(-1)!;
    const continued = step(s, "A", { kind: "promote", bench: 0 });
    expect(continued.turn).toBe(7);
    expect(continued.result).toBeNull();
    expect(continued.events.findLast((e) => e.type === "victory")).toMatchObject({
      facts: { P: false, Q: false, X: false, Y: false },
    });
    expect(walkthrough("B").at(-1)).toMatchObject({ turn: 6, result: { winner: "A" } });
  });
});
const corrupt: Record<string, (s: MatchState) => void> = {
  I01: (s) => (s.instances["A:0"]!.owner = "B"),
  I02: (s) => (s.players.A.deck[0] = s.players.A.deck[1]!),
  I03: (s) => (s.players.B.active!.attachments[0]!.host = s.players.A.active!.id),
  I04: (s) => (s.players.A.active!.damageCounters = -1),
  I05: (s) => s.turn++,
  I06: (s) => (s.window = "Z"),
  I07: (s) => (s.players.A.prizes[0]!.slot = 2),
  I08: (s) => {
    if (s.next.type === "decision") s.next.group.generation++;
  },
  I09: (s) => (s.players.B.attached = false),
  I10: (s) => s.commitVersion++,
  I11: (s) => s.players.A.epoch++,
  I12: (s) => (s.result = { winner: "A", reason: "ordinary" }),
};
it.each(Object.keys(corrupt))("%s detects corrupted snapshots", (code) => {
  const s = clone(states[code === "I08" ? 11 : 6]!);
  expect(checkInvariants(s, DEFAULT_RULE_SCRIPTS)).toEqual([]);
  corrupt[code]!(s);
  expect(checkInvariants(s, DEFAULT_RULE_SCRIPTS).map((x) => x.code)).toContain(code);
  expect(restoreMatch(s, example(), DEFAULT_RULE_SCRIPTS).status).toBe("invalid");
});
