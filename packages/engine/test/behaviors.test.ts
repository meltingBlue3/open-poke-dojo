import { expect, it } from "vitest";
import {
  activeBehaviorIds,
  advanceMatch,
  BUILTIN_BEHAVIORS,
  canonical,
  collectDefinitionBehaviors,
  createBehaviorSet,
  currentBehaviorSet,
  findBehaviorResolutionErrors,
  attacks,
  canBehaviorAttackAgain,
  clone,
  createMatch,
  embrace,
  executingAttack,
  executeBehaviorMainAction,
  getCardBehavior,
  handRefs,
  isSerializableJson,
  legalActions,
  listCardBehaviors,
  moves,
  other,
  perfectionAttacks,
  queryEffectiveAbilities,
  readMatch,
  registerCardBehavior,
  replayMatch,
  restoreMatch,
  withBehaviorSet,
  rewritten,
  type AbilitySlotDefinition,
  type Action,
  type AdvanceInput,
  type BehaviorMutation,
  type CardBehavior,
  type CardBehaviorSet,
  type CardDefinition,
  type CardDefinitionId,
  type Decision,
  type EffectNode,
  type GameplayCardId,
  type MatchConfig,
  type MatchState,
  type SeatId,
} from "../src/index.js";
import { Mutation } from "../src/effects/mutate.js";
import { validateStepState } from "../src/effects/handlers/registry.js";

const nodes = (id: string): EffectNode[] => [{ kind: "behavior", id, params: { points: 2 } }];
const identity = (name: string) => ({
  name,
  gameplayId: name as GameplayCardId,
  definitionId: name as CardDefinitionId,
});
const slot = (name: string, fields: Partial<AbilitySlotDefinition>): AbilitySlotDefinition => ({
  id: name as AbilitySlotDefinition["id"],
  name,
  ...fields,
});
const body = { id: "test-hit", name: "Hit", damage: 10, cost: [] };
const pokemon = {
  ...identity("Host"),
  category: "pokemon",
  basic: true,
  hp: 100,
  retreat: 1,
  attribute: 5,
  weakness: null,
  resistance: null,
  attacks: [body],
  abilities: [],
} satisfies CardDefinition;
function config(id: string | null = "test-behavior"): MatchConfig {
  const defs: CardDefinition[] = [
    {
      ...pokemon,
      abilities: [
        slot("r", { rule: "rewrite" }),
        slot("e", { rule: "embrace" }),
        slot("h", { behavior: "harmony" }),
        slot("p", { rule: "perfection", behavior: "perfection" }),
        slot("f", { behavior: "festival" }),
      ],
    },
    { ...pokemon, ...identity("Borrowed"), ruleTags: ["GX"] },
    {
      ...identity("Stadium"),
      category: "trainer",
      subtype: "stadium",
      festivalGrounds: true,
      requires: "none",
      effect: [],
    },
    { ...identity("Energy"), category: "energy", basic: true, provides: [5] },
    {
      ...identity("Item"),
      category: "trainer",
      subtype: "item",
      requires: "none",
      effect: id === null ? [] : nodes(id),
    },
    { ...pokemon, ...identity("Opponent") },
  ];
  const deck = (head: number[]) => [...head, ...Array<number>(60 - head.length).fill(4)];
  const order = Array.from({ length: 60 }, (_, i) => i);
  return {
    matchId: "l5",
    rules: {
      version: "l5",
      deckSize: 60,
      benchSize: 5,
      prizeCount: 6,
      copyLimit: 4,
      firstTurn: { attack: true, supporter: false },
    },
    content: {
      version: "l5",
      definitions: Object.fromEntries(defs.map((d) => [d.gameplayId, d])),
      prints: Object.fromEntries(
        defs.map((d, i) => [i + 1, { printId: i + 1, gameplayId: d.gameplayId }]),
      ),
    },
    decks: { A: deck([1, 2, 3, 5]), B: deck([6]) },
    random: { version: "scripted-tape-v1", tape: [true, order, order] },
  };
}
function next(s: MatchState, input: AdvanceInput, behaviors?: CardBehaviorSet) {
  const r = advanceMatch(s, input, behaviors);
  expect(r.status).toBe("candidate");
  return r.state;
}
function answer(s: MatchState, seat: SeatId, decision: Decision, behaviors?: CardBehaviorSet) {
  return next(
    s,
    {
      commandId: "d" + s.commitVersion,
      actorSeat: seat,
      expectedPromptGeneration: s.observerPromptSeq[seat],
      payload: { type: "decision", decision },
    },
    behaviors,
  );
}
function act(s: MatchState, action: Action, behaviors?: CardBehaviorSet) {
  return next(
    s,
    {
      commandId: "a" + s.commitVersion,
      actorSeat: s.current,
      expectedCommitVersion: s.commitVersion,
      payload: { type: "action", action },
    },
    behaviors,
  );
}
function opening(id?: string | null, behaviors?: CardBehaviorSet) {
  let s = createMatch(config(id), behaviors).state;
  s = answer(s, "A", { kind: "order", choice: "first" }, behaviors);
  for (const seat of ["A", "B"] as const) {
    const hand = handRefs(s, seat);
    s = answer(
      s,
      seat,
      {
        kind: "placement",
        active: hand[0]!,
        bench: seat === "A" ? [hand[1]!] : [],
      },
      behaviors,
    );
  }
  return s;
}
function withBuiltinBoard() {
  const s = opening(null),
    p = s.players.A;
  const stadium = p.hand.splice(
    p.hand.findIndex((card) => s.instances[card]!.printId === 3),
    1,
  )[0]!;
  s.stadium = { card: stadium, owner: "A", enteredAtCommit: s.commitVersion };
  const energy = p.hand.findIndex((card) => s.instances[card]!.printId === 4);
  p.discard.push(...p.hand.splice(energy, 1));
  s.progress.strike = { turn: s.turn, user: p.active!.id, count: 1, granted: false };
  return s;
}

it("registers the five builtins and deduplicates legacy and declared IDs", () => {
  expect(
    listCardBehaviors()
      .map((b) => b.id)
      .sort(),
  ).toEqual(["embrace", "festival", "harmony", "perfection", "rewrite"]);
  expect(
    activeBehaviorIds([
      slot("a", { behavior: "embrace", rule: "embrace" }),
      slot("b", { rule: "perfection", behavior: "festival" }),
      slot("c", { rule: "gas" }),
    ]),
  ).toEqual(["embrace", "festival", "perfection"]);
  expect(() => registerCardBehavior({ id: "embrace" })).toThrow(/duplicate/);
  const first = registerCardBehavior({ id: "ephemeral" });
  first();
  const second = registerCardBehavior({ id: "ephemeral" });
  try {
    first();
    expect(getCardBehavior("ephemeral").id).toBe("ephemeral");
  } finally {
    second();
  }
  expect(() => getCardBehavior("ephemeral")).toThrow(/unregistered/);
});
function checkBuiltins(s: MatchState, enabled: boolean) {
  const host = s.players.A.active!;
  const supporter = {
    ...identity("Supporter"),
    category: "trainer",
    subtype: "supporter",
    requires: "none",
    effect: [],
  } satisfies CardDefinition;
  expect(rewritten(s, "B", supporter)).toEqual(
    enabled
      ? {
          ...supporter,
          requires: "deck",
          effect: [
            { kind: "draw_cards", count: 1 },
            { kind: "pause" },
            { kind: "draw_cards", count: 2 },
          ],
        }
      : supporter,
  );
  expect(perfectionAttacks(s, host)).toHaveLength(enabled ? 1 : 0);
  const borrowed = attacks(s, host).find((x) => x.borrowed);
  expect(!!borrowed).toBe(enabled);
  if (borrowed?.borrowed) {
    s.progress.strike!.copied = borrowed.borrowed;
    expect(executingAttack(s, borrowed.id)).toMatchObject({ declared: { id: borrowed.id }, body });
    delete s.progress.strike!.copied;
  }
  expect(canBehaviorAttackAgain(s, host, queryEffectiveAbilities(s, host))).toBe(enabled);
  expect(moves(s, true).includes(body.id)).toBe(enabled);
  const actions = legalActions(s, "A");
  expect(actions.some((a) => a.kind === "embrace")).toBe(enabled);
  expect(embrace(s, "A")).toEqual(actions.filter((a) => a.kind === "embrace"));
  expect(actions.some((a) => a.kind === "attach_batch")).toBe(enabled);
  if (enabled)
    expect(actions.findIndex((a) => a.kind === "embrace")).toBeLessThan(
      actions.findIndex((a) => a.kind === "attach_batch"),
    );
}
it("dispatches all five plugins through effective abilities and suppresses all five under gas", () => {
  const s = withBuiltinBoard();
  checkBuiltins(s, true);
  const rival = s.config.content.definitions.Opponent!;
  if (rival.category !== "pokemon") throw Error("bad fixture");
  rival.abilities = [slot("block", { rule: "gas" })];
  checkBuiltins(s, false);
});

it.each([true, false])(
  "embrace executes counters or pauses at the granular boundary: %s",
  (granular) => {
    const s = withBuiltinBoard(),
      host = s.players.A.active!;
    s.config.rules.granular = granular;
    let calls = 0;
    const ok = executeBehaviorMainAction(
      new Mutation(s),
      "A",
      embrace(s, "A")[0]!,
      queryEffectiveAbilities(s, host),
      () => {
        calls++;
      },
    );
    expect(ok).toBe(true);
    expect(host.attachments).toHaveLength(1);
    expect(host.damageCounters).toBe(granular ? 0 : 2);
    expect(calls).toBe(granular ? 0 : 1);
    if (granular) expect(s.progress.task).toEqual({ kind: "embrace", target: host.id, count: 2 });
  },
);

const example: CardBehavior = {
  id: "test-behavior",
  effectPromptActor: (_s, f) => other(f.controller),
  effectPrompt({ base, frame }) {
    if (!frame.stepState) return null;
    return { ...base, kind: "choose_option", reason: "test choice", options: [0, 1] };
  },
  effectExecute({ m, s, frame, answer, seat, result }, params) {
    expect("s" in m).toBe(false);
    expect("seal" in m).toBe(false);
    expect(() => s.players.A.hand.push(s.players.A.hand[0]!)).toThrow(/read-only/);
    if (!frame.stepState) {
      m.setStepState({ pending: params!.points });
      return;
    }
    if (answer?.kind !== "choose_option") throw Error("missing answer");
    m.draw(seat, "effect", answer.option);
    m.complete(result(answer.option));
  },
  effectValidateStepState: (_s, _f, data, params) =>
    Object.keys(data).length === 1 && data.pending === params?.points,
  effectProjectPromptMeta: (_s, f, _prompt, seat) =>
    seat === other(f.controller) ? { kind: "energy", energyPrint: 4 } : undefined,
};
function playItem(s: MatchState, behaviors?: CardBehaviorSet) {
  const i = s.players.A.hand.findIndex((id) => s.instances[id]!.printId === 5);
  return act(s, { kind: "trainer", cards: [handRefs(s, "A")[i]!] }, behaviors);
}

it("runs a new plugin through createMatch/advanceMatch, private prompts, JSON restoration and cleanup", () => {
  const unregister = registerCardBehavior(example);
  try {
    const paused = playItem(opening()),
      f = paused.stack.at(-1)!;
    expect(f.stepState).toEqual({ kind: "behavior", id: example.id, data: { pending: 2 } });
    const view = (seat: SeatId) => readMatch(paused, { role: "player", seat });
    expect(view("B")).toMatchObject({
      prompt: { kind: "choose_option", seat: "B" },
      promptMeta: { energyPrint: 4 },
    });
    expect(view("A")).toMatchObject({ promptMeta: null });
    const resume = (s: MatchState) => answer(s, "B", { kind: "choose_option", option: 1 });
    const final = resume(paused);
    expect(resume(clone(paused))).toEqual(final);
    expect(final.next.type).toBe("action");
    expect(final.stack).toHaveLength(0);
    expect(final.players.A.hand.length).toBe(paused.players.A.hand.length + 1);
    for (const data of [
      { pending: 3 },
      { pending: 2, extra: undefined },
      { pending: NaN },
      { pending: () => 1 },
    ]) {
      const dirty = clone(paused);
      dirty.stack.at(-1)!.stepState = { kind: "behavior", id: example.id, data };
      expect(validateStepState(dirty, dirty.stack.at(-1)!)).toBe(false);
      expect(() => resume(dirty)).toThrow(/invalid behavior step state/);
    }
    const wrong = clone(paused);
    wrong.stack.at(-1)!.stepState = { kind: "behavior", id: "different", data: { pending: 2 } };
    expect(() => resume(wrong)).toThrow(/invalid behavior step state/);
  } finally {
    unregister();
  }
  expect(() => getCardBehavior(example.id)).toThrow(/unregistered/);
});
it("rejects missing plugins, missing executors and state without a validator", () => {
  expect(() => createMatch(config("missing"))).toThrow(/unregistered card behavior/);
  const stop = registerCardBehavior({ id: "incomplete" });
  try {
    expect(() => createMatch(config("incomplete"))).toThrow(/missing effectExecute/);
  } finally {
    stop();
  }
  const unchecked: CardBehavior = { ...example, id: "unchecked" };
  delete unchecked.effectValidateStepState;
  const noValidator = registerCardBehavior(unchecked);
  try {
    expect(() => playItem(opening("unchecked"))).toThrow();
  } finally {
    noValidator();
  }
});
it("rejects non-JSON writes at the L0 boundary and expires mutation capabilities after execution", () => {
  let captured: BehaviorMutation | undefined;
  const stop = registerCardBehavior({
    id: "bad-write",
    effectExecute({ m }) {
      captured = m;
      m.setStepState({ pending: NaN });
    },
  });
  try {
    expect(() => playItem(opening("bad-write"))).toThrow(/invalid behavior step state/);
    expect(() => captured!.draw("A", "effect", 1)).toThrow(/expired/);
  } finally {
    stop();
  }
});
it("accepts only lossless plain JSON within its depth limit", () => {
  const shared = { value: 1 };
  expect(isSerializableJson({ text: "", arr: [null, true, shared, shared] })).toBe(true);
  expect(isSerializableJson([[1]], 2)).toBe(true);
  expect(isSerializableJson([[1]], 1)).toBe(false);
  const cycle: unknown[] = [];
  cycle.push(cycle);
  for (const value of [
    () => 1,
    undefined,
    Symbol(),
    BigInt(1),
    NaN,
    Infinity,
    -Infinity,
    { x: undefined },
    new Map(),
    new Array(1),
    { [Symbol("lost")]: 42 },
    cycle,
    Object.defineProperty({}, "x", {
      get() {
        throw Error("must not invoke getters");
      },
    }),
  ])
    expect(isSerializableJson(value)).toBe(false);
});
it("orders frozen snapshots independently of registration and keeps nested scopes isolated", () => {
  const z: CardBehavior = { id: "Z" };
  const a: CardBehavior = { id: "a" };
  const early: CardBehavior = { id: "early", priority: -20 };
  const reversed = createBehaviorSet([z, a, early]);
  const forward = createBehaviorSet([early, a, z]);
  expect([...reversed.keys()]).toEqual([...forward.keys()]);
  expect([...reversed.keys()]).toEqual([
    "early",
    "embrace",
    "Z",
    "a",
    "festival",
    "harmony",
    "perfection",
    "rewrite",
  ]);
  expect(Object.isFrozen(reversed)).toBe(true);
  expect(Object.isFrozen(reversed.get("a"))).toBe(true);
  expect(Object.isFrozen(BUILTIN_BEHAVIORS)).toBe(true);
  expect(BUILTIN_BEHAVIORS.every(Object.isFrozen)).toBe(true);
  expect(() => Object.assign(a, { priority: 99 })).not.toThrow();
  expect(reversed.get("a")?.priority).toBeUndefined();
  expect(() => createBehaviorSet([{ id: " " }])).toThrow(/invalid/);
  expect(() => createBehaviorSet([{ id: "harmony" }])).toThrow(/duplicate/);
  expect(() =>
    createBehaviorSet([{ id: "same" }, { id: "same" }], { includeBuiltins: false }),
  ).toThrow(/duplicate/);
  const isolated = createBehaviorSet([z], { includeBuiltins: false });
  const before = currentBehaviorSet();
  withBehaviorSet(reversed, () => {
    expect(listCardBehaviors().map((b) => b.id)).toEqual([...forward.keys()]);
    expect(() =>
      withBehaviorSet(isolated, () => {
        expect(listCardBehaviors().map((b) => b.id)).toEqual(["Z"]);
        throw Error("nested");
      }),
    ).toThrow("nested");
    expect(currentBehaviorSet()).toBe(reversed);
  });
  expect(currentBehaviorSet()).toBe(before);
  const first = [registerCardBehavior(z), registerCardBehavior(early)];
  const order = listCardBehaviors().map((b) => b.id);
  first.forEach((stop) => stop());
  const second = [registerCardBehavior(early), registerCardBehavior(z)];
  try {
    expect(listCardBehaviors().map((b) => b.id)).toEqual(order);
  } finally {
    second.forEach((stop) => stop());
  }
});

it("explicit behavior sets follow synchronous match entry points without entering snapshots or defaults", () => {
  const set = createBehaviorSet([example]);
  const global = currentBehaviorSet();
  const paused = playItem(opening(example.id, set), set);
  expect(currentBehaviorSet()).toBe(global);
  expect(() => getCardBehavior(example.id)).toThrow(/unregistered/);
  expect(readMatch(paused, { role: "player", seat: "B" }, set)).toMatchObject({
    promptMeta: { energyPrint: 4 },
  });
  const final = answer(paused, "B", { kind: "choose_option", option: 1 }, set);
  const json = JSON.parse(JSON.stringify(final)) as MatchState;
  expect(isSerializableJson(final)).toBe(true);
  expect(canonical(json)).toBe(canonical(final));
  expect(replayMatch(config(), json.inputs, json, set)).toEqual({
    status: "verified",
    state: final,
  });
  expect(restoreMatch(json, config(), set)).toEqual({ status: "restored", state: final });
  expect(currentBehaviorSet()).toBe(global);
  expect(() => createMatch(config())).toThrow(/unregistered/);
});

it("scans every definition effect location and nested branch, merging execution requirements", () => {
  const node = (id: string): EffectNode => ({ kind: "behavior", id });
  const attack = {
    ...body,
    preDamageEffect: [node("pre")],
    a5Effect: [
      {
        kind: "conditional",
        condition: "has_deck",
        then: [{ kind: "repeat", count: 2, nodes: [node("then")] }],
        otherwise: [
          {
            kind: "choose_one",
            branches: [[node("one")], [{ kind: "choose_order", branches: [[node("order")]] }]],
          },
        ],
      },
      { kind: "random_branch", heads: [node("heads")], tails: [node("tails")] },
      {
        kind: "bench_from_discard",
        max: 1,
        onPlaced: [{ kind: "dependent", step: 0, nodes: [node("placed")] }],
      },
    ] satisfies EffectNode[],
    extraEnergyEffect: { cost: [], effect: [node("extra")] },
  };
  const definition: CardDefinition = {
    ...identity("Trainer"),
    category: "trainer",
    subtype: "pokemon_tool",
    requires: "none",
    effect: [
      { kind: "additional_discard", count: 1, paid: [node("paid")], unpaid: [node("unpaid")] },
    ],
    grant: slot("grant", {
      behavior: "grant",
      activation: { trigger: "manual", effect: [node("grant")] },
    }),
    grantedAttacks: [{ ...body, a5Effect: [node("granted")] }],
    asPokemon: {
      ...pokemon,
      abilities: [
        slot("explicit", { behavior: "as-pokemon" }),
        slot("bad", { rule: "not-a-rule" as NonNullable<AbilitySlotDefinition["rule"]> }),
        slot("activated", { activation: { trigger: "manual", effect: [node("activation")] } }),
      ],
      attacks: [attack],
    },
  };
  const { requirements, errors } = collectDefinitionBehaviors(definition);
  expect(errors).toEqual([expect.stringContaining("not-a-rule")]);
  expect(requirements).toEqual(
    [
      "activation",
      "as-pokemon",
      "extra",
      "grant",
      "granted",
      "heads",
      "one",
      "order",
      "paid",
      "placed",
      "pre",
      "tails",
      "then",
      "unpaid",
    ].map((id) => ({ id, requiresEffectExecute: id !== "as-pokemon" })),
  );
});

it.each(["ability", "nested", "executor", "rule"] as const)(
  "fails fast on %s at opening, but only for reachable definitions",
  (mode) => {
    const c = config(null);
    const mon = c.content.definitions.Host!;
    if (mon.category !== "pokemon") throw Error("fixture");
    // The fixture shares base arrays with its rival; mutate only the reachable Host definition.
    mon.abilities = [...mon.abilities];
    mon.attacks = [...mon.attacks];
    if (mode === "ability") mon.abilities.push(slot("custom", { behavior: "missing-ability" }));
    else if (mode === "rule")
      mon.abilities.push(
        slot("custom", { rule: "bad-rule" as NonNullable<AbilitySlotDefinition["rule"]> }),
      );
    else
      mon.attacks[0] = {
        ...body,
        a5Effect: [
          {
            kind: "conditional",
            condition: "has_deck",
            then: [
              {
                kind: "repeat",
                count: 2,
                nodes: nodes(mode === "nested" ? "missing-nested" : "no-executor"),
              },
            ],
          },
        ],
      };
    const set = createBehaviorSet([{ id: "no-executor" }]);
    const message = {
      ability: "missing-ability",
      nested: "missing-nested",
      executor: "missing effectExecute",
      rule: "bad-rule",
    }[mode];
    expect(() => createMatch(c, set)).toThrow(message);
    c.rules.strictCombinationAdmission = true;
    const rejected = createMatch(c, set);
    expect(rejected).toMatchObject({
      status: "unresolved_ruling",
      events: [],
      receipt: null,
      diagnostic: { step: "admission", missingEvidence: expect.stringContaining(message) },
    });
    expect(rejected.state.random.cursor).toBe(0);
    expect(findBehaviorResolutionErrors(c.content, c.decks.B, set)).toEqual([]);
    expect(findBehaviorResolutionErrors(c.content, undefined, set)).toEqual([
      expect.stringContaining(message),
    ]);
  },
);
