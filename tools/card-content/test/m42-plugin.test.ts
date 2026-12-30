import { expect, it } from "vitest";
import {
  advanceMatch,
  canonical,
  checkInvariants,
  createMatch,
  createScriptSet,
  EMPTY_SCRIPT_SET,
  findScriptResolutionErrors,
  isSerializableJson,
  readMatch,
  replayMatch,
  restoreMatch,
  stateDigest,
  type CardScriptSet,
  type MatchState,
  type ObserverRole,
} from "@open-poke-dojo/engine";
import { DEFAULT_RULE_SCRIPTS, createRulesScriptSet, materialize } from "@open-poke-dojo/rules";
import { auditContentBundle } from "@open-poke-dojo/rule-audit";
import {
  answer,
  decisionInput,
  fixture,
  interactive,
  interactiveId,
  itemPrint,
  open,
  play,
  privatePrint,
  rewriter,
} from "./m42-plugin-fixture.js";

const hiddenObservers = [
  { role: "player", seat: "B" },
  { role: "spectator" },
  { role: "public_replay" },
] as const satisfies readonly ObserverRole[];

function checkHidden(s: MatchState, set: CardScriptSet) {
  for (const observer of hiddenObservers) {
    const view = readMatch(s, observer, set);
    if (!("players" in view)) throw Error("unexpected verifier view");
    expect(view.players.A.hand).toBeNull();
    expect(view.prompt).toBeNull();
    expect(view.promptMeta).toBeNull();
    expect(canonical(view)).not.toContain(String(privatePrint));
    expect(canonical(view)).not.toContain("stepState");
    expect(canonical(view)).not.toContain(interactiveId);
  }
}

function assertVerified(s: MatchState, set: CardScriptSet) {
  expect(checkInvariants(s, set)).toEqual([]);
  expect(isSerializableJson(s)).toBe(true);
  const snap = JSON.parse(JSON.stringify(s)) as MatchState;
  expect(canonical(snap)).toBe(canonical(s));
  const replay = replayMatch(s.config, s.inputs, snap, set);
  expect(replay.status).toBe("verified");
  if (replay.status !== "verified") throw Error(replay.status);
  expect(stateDigest(replay.state)).toBe(stateDigest(s));
  expect(replay.state.receipts.map((r) => r.stateDigest)).toEqual(
    s.receipts.map((r) => r.stateDigest),
  );
  return replay.state;
}

function pausedChoice() {
  const { config } = fixture([{ kind: "behavior", id: interactiveId }]);
  const set = createRulesScriptSet([interactive]);
  const opening = open(config, set);
  const paused = play(opening, set);
  expect(paused.stack.at(-1)?.stepState).toEqual({
    kind: "behavior",
    id: interactiveId,
    data: { print: privatePrint },
  });
  return { config, paused, set };
}

it.each([0, 1])("L5 private choice %i persists, projects, restores and verifies", (choice) => {
  const original = [...DEFAULT_RULE_SCRIPTS.keys()];
  const { config, paused, set } = pausedChoice();
  expect(Object.isFrozen(set)).toBe(true);
  expect(Object.isFrozen(set.get(interactiveId))).toBe(true);
  const own = readMatch(paused, { role: "player", seat: "A" }, set);
  expect(own).toMatchObject({
    prompt: { kind: "choose_option", seat: "A", options: [0, 1] },
    promptMeta: { sourcePrint: itemPrint, energyPrint: privatePrint },
  });
  if (!("promptMeta" in own)) throw Error("unexpected verifier view");
  expect(own.promptMeta).not.toHaveProperty("kind");
  checkHidden(paused, set);
  assertVerified(paused, set);

  const snapshot = JSON.parse(JSON.stringify(paused)) as MatchState;
  const restored = restoreMatch(snapshot, config, set);
  expect(restored.status).toBe("restored");
  if (restored.status !== "restored") throw Error("restore failed");
  const submitted = { kind: "choose_option", option: choice } as const;
  const final = answer(restored.state, "A", submitted, set);
  const direct = answer(paused, "A", submitted, set);
  expect(canonical(final)).toBe(canonical(direct));
  expect(final.stack).toHaveLength(0);
  expect(final.next.type).toBe("action");
  expect(final.players.A.hand.length).toBe(paused.players.A.hand.length + choice);
  expect(final.players.A.hand.some((id) => final.instances[id]!.printId === privatePrint)).toBe(
    choice === 1,
  );
  checkHidden(final, set);
  checkHidden(assertVerified(final, set), set);
  expect([...DEFAULT_RULE_SCRIPTS.keys()]).toEqual(original);
  expect(DEFAULT_RULE_SCRIPTS.has(interactiveId)).toBe(false);
  expect(EMPTY_SCRIPT_SET.has(interactiveId)).toBe(false);
  expect(replayMatch(config, final.inputs, final, DEFAULT_RULE_SCRIPTS).status).toBe(
    "unresolved_ruling",
  );
});

it.each([
  { id: interactiveId, data: { print: "cn:" + (privatePrint + "cn:1") } },
  { id: interactiveId, data: { print: privatePrint, extra: true } },
  { id: "wrong-plugin", data: { print: privatePrint } },
  { id: interactiveId, data: { print: NaN } },
])("invalid plugin state is rejected before another command or snapshot restore: %j", (bad) => {
  const { config, paused, set } = pausedChoice();
  const modified = JSON.parse(JSON.stringify(paused)) as MatchState;
  modified.stack.at(-1)!.stepState = { kind: "behavior", ...bad };
  const command = decisionInput(modified, "A", { kind: "choose_option", option: 1 });
  expect(() => advanceMatch(modified, command, set)).toThrow(/invalid behavior step state/);
  expect(restoreMatch(modified, config, set).status).toBe("invalid");
  expect(replayMatch(config, modified.inputs, modified, set).status).toBe("diverged");
});

it("rejects off-menu and non-controller decisions while preserving the pending frame", () => {
  const { paused, set } = pausedChoice();
  for (const [seat, option] of [
    ["A", 2],
    ["B", 1],
  ] as const) {
    const result = advanceMatch(
      paused,
      decisionInput(paused, seat, { kind: "choose_option", option }),
      set,
    );
    expect(result.status).toBe("rejected");
    expect(canonical(result.state)).toBe(canonical(paused));
  }
});

it("same priority uses lexical ID, lower priority runs first, and actual effects replay identically", () => {
  const first = rewriter("m42-first", -25, (n) => n + 1);
  const middle = rewriter("m42-a", 0, (n) => n * 2);
  const last = rewriter("m42-z", 0, (n) => n + 3);
  const { config } = fixture([{ kind: "draw_cards", count: 1 }], [last.id, middle.id, first.id]);
  const sets = [
    createRulesScriptSet([last, middle, first]),
    createRulesScriptSet([first, middle, last]),
  ];
  for (const set of sets) {
    expect([...set.keys()].filter((key) => key.startsWith("m42-"))).toEqual([
      first.id,
      middle.id,
      last.id,
    ]);
  }
  const finals = sets.map((set) => {
    const s = open(config, set);
    const final = play(s, set);
    // (1 + 1) * 2 + 3 = 7, with one Item removed from hand.
    expect(final.players.A.hand.length).toBe(s.players.A.hand.length - 1 + 7);
    assertVerified(final, set);
    return final;
  });
  expect(canonical(finals[0])).toBe(canonical(finals[1]));
  expect([...DEFAULT_RULE_SCRIPTS.keys()].some((id) => id.startsWith("m42-"))).toBe(false);
});

it("createMatch, materialize and full catalog/preset audit fail fast without the required external executor", () => {
  const { config, catalog, decks } = fixture([{ kind: "behavior", id: interactiveId }]);
  const { content, rules } = config;
  const incomplete = createRulesScriptSet([{ id: interactiveId }]);
  const complete = createRulesScriptSet([interactive]);
  const audit = (set: CardScriptSet) => auditContentBundle(content, catalog, decks, rules, set);
  for (const [set, diagnostic] of [
    [DEFAULT_RULE_SCRIPTS, interactiveId],
    [incomplete, "missing effectExecute"],
  ] as const) {
    expect(findScriptResolutionErrors(content, undefined, set)).toEqual([
      expect.stringContaining(diagnostic),
    ]);
    const rejected = createMatch(config, set);
    expect(rejected).toMatchObject({
      status: "unresolved_ruling",
      diagnostic: { step: "admission", missingEvidence: expect.stringContaining(diagnostic) },
      receipt: null,
      events: [],
    });
    expect(rejected.state.random.cursor).toBe(0);
    expect(() =>
      createMatch({ ...config, rules: { ...rules, strictCombinationAdmission: false } }, set),
    ).toThrow(diagnostic);
    expect(materialize(content, rules, config.decks, set)).toBeNull();
    expect(audit(set)).toMatchObject({
      ok: false,
      errors: expect.arrayContaining([expect.stringContaining(diagnostic)]),
    });
  }
  const admitted = materialize(content, rules, config.decks, complete);
  expect(admitted).not.toBeNull();
  if (!admitted) throw Error("materialize did not admit plugin");
  expect(
    createMatch(
      { ...config, content: admitted.content, rules: admitted.rules, decks: admitted.rosters },
      complete,
    ).status,
  ).toBe("candidate");
  expect(audit(complete)).toEqual({ ok: true, errors: [], blockedPairs: [] });
  expect(DEFAULT_RULE_SCRIPTS.has(interactiveId)).toBe(false);
});

it("omitting a priority plugin referenced by an ability fails all three admission gates", () => {
  const first = rewriter("m42-first", -25, (n) => n + 1);
  const last = rewriter("m42-last", 10, (n) => n * 2);
  const { config, catalog, decks } = fixture(
    [{ kind: "draw_cards", count: 1 }],
    [last.id, first.id],
  );
  const complete = createRulesScriptSet([last, first]);
  const incomplete = createRulesScriptSet([first]);
  const audit = (set: CardScriptSet) =>
    auditContentBundle(config.content, catalog, decks, config.rules, set);
  const admitted = (set: CardScriptSet) =>
    materialize(config.content, config.rules, config.decks, set);
  expect(createMatch(config, incomplete)).toMatchObject({
    status: "unresolved_ruling",
    diagnostic: { missingEvidence: expect.stringContaining(last.id) },
  });
  expect(admitted(incomplete)).toBeNull();
  expect(audit(incomplete)).toMatchObject({
    ok: false,
    errors: expect.arrayContaining([expect.stringContaining(last.id)]),
  });
  expect(createMatch(config, complete).status).toBe("candidate");
  expect(admitted(complete)).not.toBeNull();
  expect(audit(complete)).toEqual({ ok: true, errors: [], blockedPairs: [] });
  expect(DEFAULT_RULE_SCRIPTS.has(last.id)).toBe(false);
});

it("admits a shipped L5 through the audited default but not through a missing or empty engine set", () => {
  const id = "rules.discard-top-up-to";
  const { config, catalog, decks } = fixture([{ kind: "behavior", id, params: { max: 6 } }]);
  const empty = createScriptSet();
  expect(auditContentBundle(config.content, catalog, decks, config.rules).ok).toBe(true);
  expect(auditContentBundle(config.content, catalog, decks, config.rules, empty).ok).toBe(false);
  const audit = (set?: CardScriptSet) =>
    auditContentBundle(config.content, catalog, decks, config.rules, set);
  expect(audit(empty).ok).toBe(false);
  expect(audit(DEFAULT_RULE_SCRIPTS).ok).toBe(true);
  for (const behaviors of [undefined, empty]) {
    expect(findScriptResolutionErrors(config.content, undefined, behaviors)).toEqual([
      expect.stringContaining(id),
    ]);
    expect(materialize(config.content, config.rules, config.decks, behaviors)).toBeNull();
    expect(createMatch(config, behaviors).status).toBe("unresolved_ruling");
  }
  expect(createMatch(config, DEFAULT_RULE_SCRIPTS).status).toBe("candidate");
});
