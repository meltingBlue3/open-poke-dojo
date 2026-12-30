import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { it, expect } from "vitest";
import {
  createMatch,
  advanceMatch,
  readMatch,
  restoreMatch,
  replayMatch,
  checkInvariants,
  clone,
  handRefs,
  type MatchState,
} from "@open-poke-dojo/engine";
import { walkthrough, step, command, placement, permutation, example } from "../src/index.js";
const states = walkthrough(),
  open = states[1]!,
  sealed = states[2]!,
  main = states[3]!,
  final = states[12]!;
function violation(s: MatchState, code: string) {
  expect(checkInvariants(s, DEFAULT_RULE_SCRIPTS).map((x) => x.code)).toContain(code);
}
function supplement(basic: boolean) {
  const c = example();
  if (basic) c.decks.A[13] = "cn:209";
  const miss = permutation();
  [miss[0], miss[7]] = [7, 0];
  c.random = { version: "scripted-tape-v1", tape: [true, permutation(), miss, miss] };
  let s = step(createMatch(c, DEFAULT_RULE_SCRIPTS).state, "A", { kind: "order", choice: "first" });
  s = step(s, "A", placement(s, "A"));
  s = step(s, "B", placement(s, "B"));
  return step(s, "A", { kind: "bonus", count: 1 });
}
it("keeps S5 and visible revisions independent of hidden Basics", () => {
  const a = supplement(true),
    b = supplement(false);
  const owner = { role: "player", seat: "A" } as const;
  expect(readMatch(a, owner, DEFAULT_RULE_SCRIPTS)).not.toEqual(
    readMatch(b, owner, DEFAULT_RULE_SCRIPTS),
  );
  expect(readMatch(b, owner, DEFAULT_RULE_SCRIPTS)).toMatchObject({
    prompt: { kind: "supplement", options: [] },
  });
  const after = [a, b].map((s) => step(s, "A", { kind: "supplement", bench: [] }));
  for (const o of [
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const) {
    expect(readMatch(a, o, DEFAULT_RULE_SCRIPTS)).toEqual(readMatch(b, o, DEFAULT_RULE_SCRIPTS));
    expect(readMatch(after[0]!, o, DEFAULT_RULE_SCRIPTS)).toEqual(
      readMatch(after[1]!, o, DEFAULT_RULE_SCRIPTS),
    );
    expect(readMatch(open, o, DEFAULT_RULE_SCRIPTS)).toEqual(
      readMatch(sealed, o, DEFAULT_RULE_SCRIPTS),
    );
  }
  expect(sealed.observerVersions.A).toBe(open.observerVersions.A + 1);
});
function move(c: ReturnType<typeof example>) {
  const d = c.content.definitions[c.content.prints["cn:209"]!.gameplayId]!;
  if (d.category !== "pokemon") throw Error();
  return d;
}
it("rejects same-version definition and rule substitution", () => {
  const rules = clone(open);
  Object.assign(rules.config.rules, { copyLimit: 5 });
  expect(restoreMatch(rules, example(), DEFAULT_RULE_SCRIPTS).status).toBe("invalid");
  const s = clone(open);
  move(s.config).attacks[0]!.damage = 60;
  violation(s, "I01");
  expect(restoreMatch(s, example(), DEFAULT_RULE_SCRIPTS).status).toBe("invalid");
  expect(replayMatch(example(), s.inputs, s, DEFAULT_RULE_SCRIPTS)).toMatchObject({
    status: "diverged",
    at: 0,
    field: "config",
  });
  const changed = example();
  move(changed).attacks[0]!.damage = 60;
  expect(replayMatch(changed, open.inputs, open, DEFAULT_RULE_SCRIPTS)).toMatchObject({
    status: "diverged",
    at: 0,
    field: "manifest",
  });
  expect(
    restoreMatch(createMatch(changed, DEFAULT_RULE_SCRIPTS).state, example(), DEFAULT_RULE_SCRIPTS)
      .status,
  ).toBe("invalid");
});
it("requires freshness at runtime and binds retries to original authorization", () => {
  const action = command(main, "A", { kind: "pass" });
  const decision = command(open, "A", placement(open, "A"));
  for (const [state, input, key] of [
    [main, action, "expectedCommitVersion"],
    [open, decision, "expectedPromptGeneration"],
  ] as const) {
    const bad = clone(input);
    Reflect.deleteProperty(bad, key);
    expect(advanceMatch(state, bad, DEFAULT_RULE_SCRIPTS).status).toBe("stale");
    const accepted = advanceMatch(state, input, DEFAULT_RULE_SCRIPTS).state;
    expect(advanceMatch(accepted, input, DEFAULT_RULE_SCRIPTS).status).toBe("idempotent_replay");
    expect(advanceMatch(accepted, { ...input, [key]: 99 }, DEFAULT_RULE_SCRIPTS).status).toBe(
      "command_id_conflict",
    );
  }
});
it("rejects action probes identically while either placement answer is pending", () => {
  const probe = command(sealed, "B", { kind: "pass" });
  for (const state of [open, sealed])
    expect(advanceMatch(state, probe, DEFAULT_RULE_SCRIPTS).status).toBe("rejected");
});
it("suspends checkup for a lethal checkpoint and never starts another turn after victory", () => {
  const s = clone(main);
  s.players.B.active!.damageCounters = 6;
  const pending = step(s, "A", { kind: "pass" });
  expect(pending.window).toBe("K");
  const ended = step(pending, "A", { kind: "prize", slot: 0 });
  expect(ended.result?.winner).toBe("A");
  expect(ended.turn).toBe(1);
});
it("does not expose a sealed answer by testing a guessed version", () => {
  const input = command(open, "B", placement(open, "B"));
  for (const state of [open, sealed]) {
    expect(
      advanceMatch(
        state,
        { ...input, expectedCommitVersion: sealed.commitVersion },
        DEFAULT_RULE_SCRIPTS,
      ).status,
    ).toBe("stale");
    expect(advanceMatch(state, input, DEFAULT_RULE_SCRIPTS).status).toBe("candidate");
  }
});
it.each(["attack", "ability"])("rejects duplicate %s slots", (kind) => {
  const c = example(),
    d = move(c);
  if (kind === "attack") d.attacks.push({ ...d.attacks[0]!, cost: [] });
  else d.abilities.push(...Array(2).fill({ id: "same", name: "slot" }));
  expect(() => createMatch(c, DEFAULT_RULE_SCRIPTS)).toThrow();
});
it("reports missing evidence, malformed material, and earliest input divergence", () => {
  expect(replayMatch(example(), final.inputs, undefined, DEFAULT_RULE_SCRIPTS).status).toBe(
    "insufficient_evidence",
  );
  const c = example();
  c.random = { version: "scripted-tape-v1", tape: [true] };
  expect(replayMatch(c, final.inputs, undefined, DEFAULT_RULE_SCRIPTS)).toMatchObject({
    status: "invalid_material",
    at: 1,
  });
  const inputs = clone(final.inputs);
  inputs[3]!.expectedCommitVersion = 88;
  expect(replayMatch(example(), inputs, final, DEFAULT_RULE_SCRIPTS)).toMatchObject({
    status: "diverged",
    at: 4,
    field: "input",
  });
});
it.each(["eventEnd", "cursor", "nextDigest", "stateDigest"] as const)(
  "checks historical %s at the originating commit",
  (key) => {
    const s = clone(final);
    if (key === "eventEnd" || key === "cursor") {
      s.receipts[2]![key] = 0;
      violation(s, "I10");
    } else s.receipts[2]![key] = "bad";
    expect(replayMatch(example(), final.inputs, s, DEFAULT_RULE_SCRIPTS)).toMatchObject({
      status: "diverged",
      at: 3,
      field: "receipt." + key,
    });
  },
);
it("refuses unknown random algorithms at every admission boundary", () => {
  const c = example();
  Object.assign(c.random, { version: "unknown", seed: [1, 2, 3, 4] });
  expect(() => createMatch(c, DEFAULT_RULE_SCRIPTS)).toThrow();
  expect(replayMatch(c, final.inputs, final, DEFAULT_RULE_SCRIPTS).status).toBe("invalid_material");
  expect(restoreMatch(final, c, DEFAULT_RULE_SCRIPTS).status).toBe("invalid");
});
it("isolates event and receipt objects from candidate and retry", () => {
  const input = command(main, "A", { kind: "pass" });
  const r = advanceMatch(main, input, DEFAULT_RULE_SCRIPTS);
  const before = clone(r.state);
  Object.assign(r.events[0]!, { turn: 99 });
  r.receipt!.cursor = 99;
  const retry = advanceMatch(r.state, input, DEFAULT_RULE_SCRIPTS);
  retry.receipt!.eventEnd = 99;
  expect(r.state).toEqual(before);
});
it("checks ownerless C through K/V before T0", () => {
  const s = clone(states[5]!);
  const w = s.events.filter((e) => e.type === "window");
  const i = w.findIndex((e) => e.window === "C");
  expect(w[i]).toMatchObject({ seat: null, previousSeat: "A", nextSeat: "B" });
  expect(w.slice(i, i + 4).map((x) => x.window)).toEqual(["C", "K", "V", "T0"]);
  Object.assign(w[i]!, { seat: "A" });
  violation(s, "I05");
});
it("retains overkill damage and stops after the knockout", () => {
  const c = example();
  move(c).attacks[0]!.damage = 80;
  let s = step(createMatch(c, DEFAULT_RULE_SCRIPTS).state, "A", { kind: "order", choice: "first" });
  for (const a of ["A", "B"] as const) s = step(s, a, placement(s, a));
  s = step(s, "A", { kind: "pass" });
  s = step(s, "B", { kind: "attach", target: 0, card: handRefs(s, "B")[0]! });
  s = step(s, "B", { kind: "attack", attack: "D0033" });
  expect(s.events.find((e) => e.type === "damage")).toMatchObject({ remaining: -20 });
  expect(s.pendingPrizes).toHaveLength(1);
});
it("reconciles each KO to one prize and the assigned instance", () => {
  const s = clone(states[11]!);
  s.pendingPrizes.push(s.pendingPrizes[0]!);
  violation(s, "I07");
  const bad = clone(final);
  Object.assign(
    bad.events.find((e) => e.type === "prize")!,
    { card: "B:8" },
  );
  violation(bad, "I07");
});
it("reconstructs both seats and the original prompt generation", () => {
  const s = clone(open);
  if (s.next.type !== "decision") throw Error();
  const g = s.next.group;
  const last = g.prompts.pop()!;
  violation(s, "I08");
  g.prompts.push(last);
  g.generation = ++s.generation;
  for (const p of g.prompts) p.generation = g.generation;
  violation(s, "I08");
});
it("announces the S0 holder without exposing random material", () => {
  for (const seat of ["A", "B"] as const) {
    const v = readMatch(
      createMatch(example(seat), DEFAULT_RULE_SCRIPTS).state,
      { role: "spectator" },
      DEFAULT_RULE_SCRIPTS,
    );
    expect(v).toMatchObject({ choiceHolder: seat, firstPlayer: null });
    expect(JSON.stringify(v)).not.toMatch(/seed|cursor|tape/);
  }
});
