import { simulateTestHand, runTestHandStats } from "../src/verification/index.js";
import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { test, expect, expectTypeOf } from "vitest";
import {
  clone,
  createScriptSet,
  lookup,
  validateDeck,
  advanceMatch,
  restoreMatch,
  readMatch,
  createMatch,
  type AbilitySlotId,
  type AdvanceInput,
  type MatchState,
} from "@open-poke-dojo/engine";
import { standardRuleset, validateDeckForFormat } from "@open-poke-dojo/rules";
import { expandDeck } from "@open-poke-dojo/cards";
import {
  standardPlayableContent as content,
  stage3Content,
  CARD_CATALOG,
  PRESET_DECKS,
  parseDeckCode,
  exportDeckCode,
} from "@open-poke-dojo/test-utils/verification";
import * as wire from "@open-poke-dojo/protocol";
import {
  policyStreams,
  chooseObserverInput,
  policyFacts,
  runSimulatedMatch,
  type ObserverView,
} from "@open-poke-dojo/simulator";
import { auditContentBundle } from "@open-poke-dojo/rule-audit";
import { command, currentPrompt, opening } from "../src/index.js";
import {
  answer,
  attack,
  attach,
  config,
  cycle,
  pass,
  start,
  use,
  pick,
  deck,
} from "./scenarios.js";

test("declined concealed prize and ordinary prize yield identical opponent wire messages", () => {
  function path(id: string) {
    const s = attack(
      cycle(
        start(
          ["cn:31030", "cn:1", "cn:1", "cn:1", "cn:1", "cn:1", "cn:1", id],
          ["cn:209", "cn:9100"],
          [],
          [1],
        ),
      ),
      "lethal",
    );
    const project = (state: MatchState) =>
      wire.buildBattleViewEnvelope(
        state,
        { role: "player", seat: "B" },
        "online_matchmaking",
        (match, seat, version) => [match, seat, version].join("-"),
      );
    const chosen = answer(s, { kind: "prize", slot: 0 });
    if (id !== "cn:1") expect(project(chosen)).toEqual(project(s));
    const done = id === "cn:1" ? chosen : pick(chosen);
    const state = answer(done, { kind: "promote", bench: 0 });
    const env = project(state);
    expect(env.actionToken).toBeTruthy();
    const cmd = wire.ClientCommandEnvelopeSchema.parse({
      matchId: env.matchId,
      commandId: "pass",
      actionToken: env.actionToken,
      payload: { type: "action", action: { kind: "pass" } },
    });
    const input = wire.toEngineAdvanceInput(cmd, "B", state.commitVersion);
    expectTypeOf(input).toEqualTypeOf<AdvanceInput>();
    expectTypeOf(env.view).toMatchTypeOf<ObserverView>();
    const result = advanceMatch(state, input, DEFAULT_RULE_SCRIPTS);
    expect(result.status).toBe("candidate");
    const ack = wire.BattleAckSchema.parse({
      commandId: cmd.commandId,
      matchId: cmd.matchId,
      status: "accepted",
    });
    expect(
      wire.BattleAckSchema.safeParse({ ...ack, commitVersion: state.commitVersion }).success,
    ).toBe(false);
    expect(
      wire.ClientCommandEnvelopeSchema.safeParse({ ...cmd, expectedCommitVersion: 0 }).success,
    ).toBe(false);
    return { env, ack, version: state.commitVersion };
  }
  const ordinary = path("cn:1"),
    special = path("cn:31017");
  expect(special.version).toBe(ordinary.version + 1);
  expect(special.env).toEqual(ordinary.env);
  expect(special.ack).toEqual(ordinary.ack);
});
test("only an active action seat receives actions and exact optional keys survive conversion", () => {
  const state = start(["cn:209"]);
  const env = wire.buildBattleViewEnvelope(
    state,
    { role: "player", seat: "A" },
    "solo_mirror",
    () => "opaque",
  );
  for (const patch of [
    { current: "B" },
    { waiting: true },
    { prompt: { kind: "order", seat: "A", generation: 1, max: 1, options: ["first"] } },
  ]) {
    const view = { ...env.view, ...patch };
    expect(
      wire.BattleViewEnvelopeSchema.safeParse({ ...env, view, prompt: view.prompt }).success,
    ).toBe(false);
  }
  const cmd = wire.ClientCommandEnvelopeSchema.parse({
    matchId: "x",
    commandId: "a",
    actionToken: "opaque",
    payload: {
      type: "action",
      action: { kind: "evolve", card: "ref", target: 0, candy: undefined },
    },
  });
  expect(wire.toEngineAdvanceInput(cmd, "A", 2).payload).toStrictEqual({
    type: "action",
    action: { kind: "evolve", card: "ref", target: 0 },
  });
  expect(
    restoreMatch(
      { ...state, manifest: { ...state.manifest, engineVersion: "0.3.0-stage3" } },
      state.config,
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("invalid");
});
test("direct placement filters banned cards, caps multi-picks and rejects excess", () => {
  const state = use(
    start(
      [
        "cn:209",
        "cn:209",
        "cn:209",
        "cn:209",
        "cn:9100",
        "cn:30016",
        ...Array<string>(8).fill("cn:1"),
        "cn:31010",
        "cn:9101",
        "cn:9102",
      ],
      ["cn:9100"],
      [1, 2, 3, 4],
      [],
      [],
      [{ kind: "search_deck", filter: "bench_basic", max: 3 }],
    ),
  );
  const p = currentPrompt(state);
  expect(p.max).toBe(1);
  const banned = p.candidates!.find((c) => c.print === "cn:31010")!;
  expect(p.options).not.toContain(banned.searchRef);
  expect(p.options).toHaveLength(2);
  for (const cards of [[banned.searchRef], p.options.map(String)])
    expect(
      advanceMatch(
        state,
        command(state, "A", { kind: "select_cards", cards }),
        DEFAULT_RULE_SCRIPTS,
      ).status,
    ).toBe("rejected");
  expect(
    answer(state, { kind: "select_cards", cards: [String(p.options[0])] }).players.A.bench,
  ).toHaveLength(5);
});
const ids = expandDeck(PRESET_DECKS[0]!.cards);
test("format binds simulator and engine admission, verification prints are unavailable", () => {
  const decks = { A: ids, B: expandDeck(PRESET_DECKS[3]!.cards) };
  const options = { content, decks, seed: 1, maxCommits: 0 };
  expect(() => runSimulatedMatch(options)).toThrow("invalid deck");
  const { state } = runSimulatedMatch({ ...options, format: "expanded" });
  expect(state.config.rules.format).toBe("expanded");
  expect(() =>
    createMatch(
      { ...state.config, rules: { ...standardRuleset, format: "standard" } },
      DEFAULT_RULE_SCRIPTS,
    ),
  ).toThrow();
  for (const id of ["cn:9100", "cn:9101", "cn:9102", "cn:9103", "cn:31030"]) {
    expect(CARD_CATALOG[id]).toBeUndefined();
    expect(stage3Content.prints[id]).toBeDefined();
    expect(validateDeck(deck([id]), content, { ...standardRuleset, format: "expanded" })).toBe(
      false,
    );
  }
});
test("Radiant limit spans names and prints", () => {
  const c = clone(content);
  for (const id of ["cn:209", "cn:32001"]) lookup(c, id).ruleTags = ["radiant"];
  for (const cards of [["cn:209"], ["cn:209", "cn:209"], ["cn:209", "cn:32001"]]) {
    const entries = [
      ...cards.map((printId) => ({ printId, count: 1 })),
      { printId: "cn:1", count: 60 - cards.length },
    ];
    const report = wire.ValidateDeckResponseSchema.parse(
      validateDeckForFormat(entries, c, standardRuleset, "standard"),
    );
    expect(report.radiantViolations).toEqual(cards.length === 1 ? [] : cards);
    expect(report.legal).toBe(cards.length === 1);
    expect(validateDeck(deck(cards), c, standardRuleset)).toBe(report.legal);
  }
});
test("mixed test hand seeds and special setup permissions", () => {
  const rate = runTestHandStats(deck(["cn:209"]), content, 0, 2000).basicRate;
  expect(rate).toBeGreaterThanOrEqual(0.07);
  expect(rate).toBeLessThanOrEqual(0.17);
  for (const [id, first, keep] of [
    ["cn:14772", true, true],
    ["cn:31008", true, false],
    ["cn:31008", false, true],
  ] as const) {
    expect(simulateTestHand(Array<string>(60).fill(id), stage3Content, 1, first)).toMatchObject({
      hasOrdinaryBasic: false,
      hasOptionalSetupKeep: keep,
      isMandatoryMulligan: !keep,
      isMulligan: !keep,
    });
  }
});
test("the tactical policy powers a stronger second attack and avoids losing its last host", () => {
  const c = config(["cn:209", "cn:1", "cn:1", "cn:9100"]);
  const mon = lookup(c.content, "cn:209");
  if (mon.category !== "pokemon") throw Error("missing form");
  mon.attacks = [
    { id: "light", name: "轻", damage: 20, cost: [1] },
    { id: "heavy", name: "重", damage: 120, cost: [1, 1] },
  ];
  const decide = (s: MatchState) => {
    const v = readMatch(s, { role: "player", seat: "A" }, DEFAULT_RULE_SCRIPTS);
    if (!("actions" in v)) throw Error("no view");
    return chooseObserverInput(v, "A", "tactical", () => 0, policyFacts(s.config.content));
  };
  const ready = cycle(attach(opening(c, [3]), "cn:1"));
  expect(decide(ready)).toMatchObject({ action: { kind: "attach", target: 0 } });
  expect(decide(attach(ready, "cn:1"))).toEqual({
    type: "action",
    action: { kind: "attack", attack: "heavy" },
  });
  const lone = config(["cn:209"]);
  const base = lookup(lone.content, "cn:209");
  if (base.category !== "pokemon") throw Error("missing form");
  base.abilities = [
    {
      id: "risk" as AbilitySlotId,
      name: "测试",
      quota: "entity",
      activation: { trigger: "manual", effect: [{ kind: "behavior", id: "knockout.source" }] },
    },
  ];
  expect(decide(opening(lone))).toMatchObject({ action: { kind: "attach" } });
});
test("the return game swaps both independent policy streams even for equal decks", () => {
  const first = policyStreams(42);
  const back = policyStreams(42, true);
  for (let i = 0; i < 5; i++) {
    expect(back.A()).toBe(first.B());
    expect(back.B()).toBe(first.A());
  }
});
test("opening choice varies, seat policy consumption is independent", () => {
  const holders = Array.from(
    { length: 20 },
    (_, seed) =>
      runSimulatedMatch({ content, seed, decks: { A: ids, B: ids }, maxCommits: 0 }).state
        .choiceHolder,
  );
  expect(new Set(holders).size).toBe(2);
  function decide(two: boolean) {
    const state = start(two ? ["cn:209", "cn:209"] : ["cn:209"], ["cn:209"]);
    const streams = policyStreams(10);
    const a = readMatch(state, { role: "player", seat: "A" }, DEFAULT_RULE_SCRIPTS);
    if (!("actions" in a)) throw Error();
    chooseObserverInput(a, "A", "beginner", streams.A, policyFacts(state.config.content));
    const b = readMatch(pass(state), { role: "player", seat: "B" }, DEFAULT_RULE_SCRIPTS);
    if (!("actions" in b)) throw Error();
    return {
      view: b,
      decision: chooseObserverInput(
        b,
        "B",
        "beginner",
        streams.B,
        policyFacts(state.config.content),
      ),
      sample: streams.B(),
    };
  }
  expect(decide(true)).toEqual(decide(false));
});
test("draft bounds apply before expansion and across import and wire", () => {
  for (const cards of [[], [{ printId: "cn:1", count: 60 }]]) {
    expect(parseDeckCode(exportDeckCode(cards))).toEqual(cards);
    wire.ImportDeckResponseSchema.parse({ cards, format: "standard" });
  }
  for (const cards of [
    Array.from({ length: 61 }, (_, i) => ({ printId: "cn:" + (i + 1), count: 1 })),
    [
      { printId: "cn:1", count: 60 },
      { printId: "cn:2", count: 1 },
    ],
    [
      { printId: "cn:1", count: 1 },
      { printId: "cn:1", count: 1 },
    ],
  ]) {
    expect(() => expandDeck(cards)).toThrow();
    expect(() => exportDeckCode(cards)).toThrow();
    expect(() =>
      parseDeckCode("OPD1-" + cards.map((c) => c.printId + "x" + c.count).join("-")),
    ).toThrow();
    expect(
      wire.CreateDeckRequestSchema.safeParse({ name: "draft", cards, format: "standard" }).success,
    ).toBe(false);
  }
});
test("audit rejects incorrect slot lists, energy costs, metadata and evolution graphs", () => {
  const c = clone(content),
    catalog = clone(CARD_CATALOG);
  function mon(id: string) {
    const d = lookup(c, id);
    if (d.category !== "pokemon") throw Error();
    return d;
  }
  const audit = () => auditContentBundle(c, catalog, [], standardRuleset).errors;
  for (const id of ["cn:11000", "cn:13066", "cn:12713"]) {
    const abilities = catalog[id]!.abilitiesSummary;
    const removed = abilities.pop()!;
    expect(audit()).toContain("catalog " + id);
    abilities.push(removed);
  }
  catalog["cn:209"]!.attacksSummary.push(catalog["cn:209"]!.attacksSummary[0]!);
  catalog["cn:32001"]!.attacksSummary[0]!.damage++;
  catalog["cn:32002"]!.attacksSummary[0]!.cost = [];
  catalog["cn:32003"]!.ruleTags = [];
  catalog["cn:30009"]!.hp = 1;
  for (const id of ["cn:209", "cn:32001", "cn:32002", "cn:32003", "cn:30009"])
    expect(audit()).toContain("catalog " + id);
  Reflect.set(mon("cn:209").attacks[0]!.cost, 0, 12);
  Object.assign(lookup(c, "cn:1"), { provides: [] });
  Object.assign(lookup(c, "cn:9181"), { energyProfile: { units: [[0]] } });
  for (const id of ["cn:209", "cn:1", "cn:9181"])
    expect(audit()).toContain(
      (id === "cn:209" ? "energy cost " : "energy ") + lookup(c, id).gameplayId,
    );
  const mid = mon("cn:32002"),
    top = mon("cn:32003");
  delete mid.evolvesFrom;
  expect(audit()).toContain("evolution " + mid.gameplayId);
  mid.evolvesFrom = top.name;
  for (const d of [mid, top]) expect(audit()).toContain("evolution " + d.gameplayId);
  mid.evolvesFrom = mon("cn:32001").name;
  top.skipFrom = mon("cn:209").name;
  expect(audit()).toContain("evolution " + top.gameplayId);
  top.evolvesFrom = mon("cn:209").name;
  delete top.skipFrom;
  expect(audit()).toContain("evolution " + top.gameplayId);
});

test("only explicit off-roster evolution with an admitted same-format placement source may omit a predecessor", () => {
  const c = clone(content),
    catalog = clone(CARD_CATALOG);
  const target = lookup(c, "cn:32003"),
    source = lookup(c, "cn:209"),
    basic = lookup(c, "cn:32001");
  if (
    target.category !== "pokemon" ||
    source.category !== "pokemon" ||
    basic.category !== "pokemon"
  )
    throw Error("bad fixture");
  const err = "evolution " + target.gameplayId;
  const audit = () => auditContentBundle(c, catalog, [], standardRuleset).errors;
  target.evolvesFrom = "absent stage-one name";
  delete target.skipFrom;
  expect(audit()).toContain(err);
  target.offRosterEvolution = true;
  expect(audit()).toContain(err);
  source.attacks[0]!.a5Effect = [
    {
      kind: "bench_from_discard",
      max: 2,
      allowEvolution: true,
      attribute: target.attribute,
      noRuleBox: true,
    },
  ];
  expect(audit()).toContain(err); // ex target does not qualify
  source.attacks[0]!.a5Effect = [
    { kind: "bench_from_discard", max: 2, allowEvolution: true, attribute: target.attribute },
  ];
  expect(audit()).not.toContain(err);
  target.evolvesFrom = basic.name; // a known card with the wrong evolution stage
  expect(audit()).toContain(err);
  target.evolvesFrom = "absent stage-one name";
  source.attacks[0]!.a5Effect = [
    {
      kind: "bench_from_discard",
      max: 2,
      allowEvolution: true,
      attribute: target.attribute === 1 ? 2 : 1,
    },
  ];
  expect(audit()).toContain(err);
});
test.each(["ability", "nested", "executor", "rule"] as const)(
  "audits unresolved %s even in definitions not used by any deck",
  (mode) => {
    const c = clone(content);
    const mon = lookup(c, "cn:209");
    if (mon.category !== "pokemon") throw Error("fixture");
    if (mode === "ability")
      mon.abilities.push({
        id: "custom" as AbilitySlotId,
        name: "Custom",
        script: "missing-ability",
      });
    else if (mode === "rule")
      Reflect.set(mon.abilities, 0, { id: "rule", name: "Rule", rule: "unknown-rule" });
    else
      mon.attacks[0]!.a5Effect = [
        {
          kind: "conditional",
          condition: "has_deck",
          then: [
            {
              kind: "sequence",
              repeat: 1,
              nodes: [
                { kind: "behavior", id: mode === "nested" ? "missing-nested" : "no-executor" },
              ],
            },
          ],
        },
      ];
    const set = createScriptSet([{ id: "no-executor" }]);
    const result = auditContentBundle(c, CARD_CATALOG, [], standardRuleset, set);
    const message = {
      ability: "missing-ability",
      nested: "missing-nested",
      executor: "missing effectExecute",
      rule: "unknown-rule",
    }[mode];
    expect(result.ok).toBe(false);
    expect(result.errors).toContainEqual(expect.stringContaining(message));
  },
);
