import { rulesPosition, DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, it } from "vitest";
import {
  advanceMatch,
  clone,
  createMatch,
  handRefs,
  legalActions,
  lookup,
  matchEnergy,
  energyUnits,
  readMatch,
  top,
  queryEffectiveAbilities,
  queryEffectiveRetreat,
  remainingHP,
  type EffectNode,
  type HandSign,
  type MatchState as S,
} from "@open-poke-dojo/engine";
import { step, currentPrompt, command, permutation, opening } from "../src/index.js";
import {
  config,
  start,
  active,
  actions,
  answer,
  auto,
  pass,
  cycle,
  attack,
  attach,
  tool,
  stadium,
  act,
  ref,
  use,
  evolve,
  pick,
  boomerang,
  challenge,
  cold,
  condition,
} from "./scenarios.js";
const fixture = (nodes: EffectNode[], tape: (number[] | boolean)[] = []) =>
  use(start(["cn:209", "cn:30016"], ["cn:209"], [], [], tape, nodes));
const choose = (s: S) =>
  answer(s, { kind: "select_target", target: String(currentPrompt(s).options[0]) });
it("E01 no duplicate or source payment", () => {
  const s = use(start(["cn:209", "cn:881"]), "cn:881"),
    card = ref(s, "cn:1");
  for (const cards of [
    [card, card],
    [card, ref(s, "cn:881")],
  ])
    expect(
      advanceMatch(s, command(s, "A", { kind: "select_cards", cards }), DEFAULT_RULE_SCRIPTS)
        .status,
    ).toBe("rejected");
});
it("E02 filtered private search accepts zero regardless of matches", () => {
  for (const id of ["cn:1", "cn:209"]) {
    const c = config(
      ["cn:209", "cn:30016"],
      ["cn:209"],
      [],
      [{ kind: "search_deck", filter: "pokemon", max: 1 }],
    );
    c.decks.A[23] = id;
    const s = use(opening(c));
    expect(currentPrompt(s).options).toHaveLength(Number(id === "cn:209"));
    expect(answer(s, { kind: "select_cards", cards: [] }).window).toBe("M");
  }
});
it("E03 public choice clamps to candidates", () => {
  const s = use(
    start(
      ["cn:209", "cn:30016", "cn:209", "cn:9100", "cn:9101"],
      ["cn:209"],
      [2, 3, 4],
      [],
      [],
      [{ kind: "select_cards", zone: "bench", min: 0, max: 2 }],
    ),
  );
  expect(currentPrompt(s)).toMatchObject({ min: 0, max: 2 });
  expect(currentPrompt(s).options).toHaveLength(3);
});
it("E04 mandatory effect clamps to one", () => {
  const s = use(
    start(
      ["cn:209", "cn:30016", "cn:209"],
      ["cn:209"],
      [2],
      [],
      [],
      [{ kind: "select_cards", zone: "bench", min: 2, max: 2 }],
    ),
  );
  expect(currentPrompt(s).exact).toBe(1);
});
it("E05 unrestricted search must take one", () => {
  const s = fixture([{ kind: "search_deck", max: 1 }]);
  expect(currentPrompt(s).exact).toBe(1);
  expect(
    advanceMatch(s, command(s, "A", { kind: "select_cards", cards: [] }), DEFAULT_RULE_SCRIPTS)
      .status,
  ).toBe("rejected");
});
it("E06 dependent effect requires actual execution", () => {
  for (const count of [0, 1, 2]) {
    const s = fixture([
      { kind: "draw_cards", count },
      { kind: "dependent", step: 0, nodes: [{ kind: "draw_cards", count: 3 }] },
    ]);
    expect(s.players.A.deck.length).toBe(46 - count - (count ? 3 : 0));
  }
});
it("E07 singleton still rotates deck epoch", () => {
  const s = fixture([{ kind: "draw_cards", count: 45 }, { kind: "shuffle_deck" }], [[0]]);
  expect(s.players.A.deckEpoch).toBe(2);
  expect(s.players.A.deck).toHaveLength(1);
});
it("E08 blocked counter leaves target unchanged", () => {
  const s = choose(
    use(
      start(
        ["cn:209", "cn:30016"],
        ["cn:9103"],
        [],
        [],
        [],
        [
          { kind: "select_target", side: "opponent", zone: "active" },
          { kind: "place_counter", count: 1 },
        ],
      ),
    ),
  );
  expect(active(s, "B").damageCounters).toBe(0);
  expect(s.events.some((e) => e.type === "effectBlocked")).toBe(true);
});
it("E09 damage and counter protections differ", () => {
  const s = attack(
    attach(
      cycle(
        attach(
          start(["cn:16275", "cn:30001"], ["cn:9102", "cn:9101", "cn:9102"], [], [1, 2]),
          "cn:30001",
        ),
      ),
      "cn:1",
    ),
    "E0030",
  );
  const done = answer(s, { kind: "allocate_counters", allocations: [1, 1] });
  expect(active(done, "B").damageCounters).toBe(0);
  expect(done.players.B.bench.map((e) => e.damageCounters)).toEqual([0, 1]);
});
it("E10 only field Recycle returns", () => {
  const s = use(
    attach(
      start(
        ["cn:209", "cn:2542", "cn:2542", "cn:30016"],
        ["cn:209"],
        [],
        [],
        [],
        [
          { kind: "move_hand", destination: "discard", count: "all" },
          { kind: "behavior", id: "verify.detach", params: { target: 0, index: 0 } },
        ],
      ),
      "cn:2542",
    ),
  );
  expect(s.players.A.hand).toEqual(["A:1"]);
  expect(s.players.A.discard).toContain("A:2");
});
it("E11 transfers both units together", () => {
  const s = use(
    attach(
      start(
        ["cn:209", "cn:9181", "cn:209", "cn:30016"],
        ["cn:209"],
        [2],
        [],
        [],
        [{ kind: "behavior", id: "verify.transfer_energy" }],
      ),
      "cn:9181",
    ),
  );
  expect(energyUnits(rulesPosition(s), active(s))).toEqual([]);
  expect(energyUnits(rulesPosition(s), s.players.A.bench[0]!)).toHaveLength(2);
});
it("E12 rainbow cannot pay twice", () => {
  expect(matchEnergy([1, 2], [[1, 2]])).toBeNull();
  expect(matchEnergy([1, 2], [[1, 2], [1]])).toEqual([1, 0]);
});
it("E13 reversal responds to changing prizes", () => {
  const s = evolve(
    cycle(attach(start(["cn:30006", "cn:30007", "cn:12786"]), "cn:12786")),
    "cn:30007",
  );
  expect(energyUnits(rulesPosition(s), active(s))).toHaveLength(1);
  s.players.B.prizes[0]!.card = null;
  expect(energyUnits(rulesPosition(s), active(s))).toHaveLength(3);
});
function quota(shared: boolean) {
  const c = config(
    ["cn:9100", "cn:9100", "cn:30016"],
    ["cn:209"],
    [],
    [{ kind: "sequence", forEach: "self", nodes: [{ kind: "place_counter", count: 1 }] }],
  );
  const d = lookup(c.content, "cn:9100"),
    v = lookup(c.content, "cn:10234");
  if (d.category === "pokemon" && v.category === "pokemon") {
    const a = clone(v.abilities[0]!);
    delete a.powerKind;
    a.quota = shared ? { group: "group" } : "entity";
    d.abilities = [a];
  }
  const s = use(opening(c, [1]));
  return act(
    s,
    actions(s).find((a) => a.kind === "ability")!,
  );
}
it("E14 scoped and shared usage", () => {
  expect(
    [false, true].map((x) => actions(quota(x)).filter((a) => a.kind === "ability").length),
  ).toEqual([1, 0]);
});
it("E15 suppression does not restore quota", () => {
  const s = quota(false);
  const used = clone(s.players.A.entityAbilityUsed);
  s.modifiers.push({
    id: "silence",
    kind: "suppress_abilities",
    scope: "global",
    owner: "A",
    value: 1,
    sourceCardId: top(active(s)),
    duration: "while_in_play",
  });
  expect(actions(s).some((a) => a.kind === "ability")).toBe(false);
  s.modifiers.pop();
  expect(actions(s).filter((a) => a.kind === "ability")).toHaveLength(1);
  expect(s.players.A.entityAbilityUsed).toEqual(used);
});
it("E16 ancient alone is not a rule box", () => {
  const s = start(["cn:16275"], ["cn:16257"]);
  expect(lookup(s.config.content, "cn:16275").hasRuleBox).toBeFalsy();
  expect(lookup(s.config.content, "cn:16257").hasRuleBox).toBe(true);
});
it("E17 retreat deltas are order independent", () => {
  const s = start(["cn:209"]);
  for (const value of [-3, 2])
    s.modifiers.push({
      id: String(value),
      kind: "retreat_delta",
      scope: "global",
      owner: "A",
      sourceCardId: top(active(s)),
      value,
      duration: "while_in_play",
    });
  expect(queryEffectiveRetreat(rulesPosition(s), active(s))).toBe(0);
  s.modifiers.reverse();
  expect(queryEffectiveRetreat(rulesPosition(s), active(s))).toBe(0);
  s.modifiers.pop();
  expect(queryEffectiveRetreat(rulesPosition(s), active(s))).toBe(3);
});
it("E18 VSTAR attack consumes shared power", () => {
  const s = attack(
    evolve(cycle(attach(start(["cn:30009", "cn:10234"]), "cn:1")), "cn:10234"),
    "v-attack",
  );
  expect(s.players.A.vstarUsed).toBe(true);
  expect(s.players.B.vstarUsed).toBe(false);
});
it("E19 recovery never repeats flip", () => {
  const s = fixture(
    [
      {
        kind: "random_branch",
        heads: [{ kind: "select_target", side: "self", zone: "active" }],
        tails: [],
      },
    ],
    [true],
  );
  expect(cold(choose(cold(s))).random.cursor).toBe(4);
});
it("E20 hidden draw stays out of spectator projection", () => {
  const s = fixture(
    [
      { kind: "shuffle_deck", reveal: 1 },
      { kind: "draw_cards", count: 1 },
    ],
    [permutation().slice(0, 46)],
  );
  expect(readMatch(s, { role: "spectator" }, DEFAULT_RULE_SCRIPTS)).toMatchObject({
    players: { A: { hand: null } },
    events: expect.arrayContaining([expect.objectContaining({ type: "cardsRevealed" })]),
  });
});
it("E21 either seat may seal first", () => {
  for (const seat of ["A", "B"] as const) {
    const s = challenge(9),
      before = readMatch(s, { role: "spectator" }, DEFAULT_RULE_SCRIPTS);
    const next = step(s, seat, { kind: "placement", active: handRefs(s, seat)[0]!, bench: [] });
    expect(readMatch(next, { role: "spectator" }, DEFAULT_RULE_SCRIPTS)).toEqual(before);
  }
});
it("E22 initialization slot identity", () => {
  const s = start(["cn:16257"]);
  const d = lookup(s.config.content, "cn:212");
  if (d.category !== "pokemon") throw Error();
  expect(d.abilities[0]?.name).toBe(queryEffectiveAbilities(rulesPosition(s), active(s))[0]?.name);
  expect(d.abilities[0]?.id).toBe("F0615");
});
it("E23 pop actual layers", () => {
  const s = use(
    pass(
      evolve(
        cycle(
          start(
            ["cn:30006", "cn:30007"],
            ["cn:209", "cn:30016"],
            [],
            [],
            [],
            [{ kind: "behavior", id: "devolve" }],
          ),
        ),
        "cn:30007",
      ),
    ),
  );
  expect(active(s).formGeneration).toBe(3);
  expect(s.players.A.hand).toContain("A:1");
});
it("E24 definition order cannot change actions", () => {
  const s = start(["cn:31030", "cn:30001"]);
  const a = actions(s);
  s.config.content.definitions = Object.fromEntries(
    Object.entries(s.config.content.definitions).reverse(),
  );
  expect(actions(s)).toEqual(a);
});
it("E25 protected bench blocks Guzma dependency", () => {
  const s = choose(
    use(cycle(start(["cn:209", "cn:9003", "cn:209"], ["cn:209", "cn:9103"], [2], [1])), "cn:9003"),
  );
  expect(top(active(s))).toBe("A:0");
  expect(top(active(s, "B"))).toBe("B:0");
});
it("E26 Rope targets active", () => {
  const s = use(start(["cn:209", "cn:9004", "cn:209"], ["cn:209", "cn:9103"], [2], [1]), "cn:9004");
  expect(currentPrompt(s).seat).toBe("B");
  expect(top(active(choose(choose(s)), "B"))).toBe("B:1");
});
it("E27 departure does not give a KO prize", () => {
  const s = fixture([{ kind: "behavior", id: "verify.return_opponent" }]);
  expect(s.result?.winner).toBe("A");
  expect(s.events.some((e) => e.type === "knockout")).toBe(false);
});
it("E28 owned and granted attacks", () => {
  for (const n of ["cn:31001", "cn:31026"]) {
    const s = attack(
      cycle(tool(stadium(start([n, "cn:31032", "cn:31040"]), "cn:31040"), "cn:31032")),
      "grant",
    );
    expect(s.progress.task?.kind).toBe(n === "cn:31001" ? undefined : "second");
  }
});
it("E29 raw heads adopted tails", () => {
  const s = fixture([{ kind: "coins", count: 1, forced: false }], [true]);
  expect(s.progress.coins[0]?.rounds[0]?.flips).toEqual([{ raw: true, adopted: false, cursor: 3 }]);
});
it("E30 double sleep always resolves both", () => {
  for (const a of [false, true])
    for (const b of [false, true]) {
      const s = auto(
        pass(
          use(
            stadium(
              start(
                ["cn:31028", "cn:30016", "cn:31003"],
                ["cn:209"],
                [],
                [],
                [a, b],
                [condition("sleep")],
              ),
              "cn:31003",
            ),
          ),
        ),
      );
      expect(active(s).conditions.exclusive === null).toBe(a && b);
      expect(s.random.cursor).toBe(5);
    }
});
it("E31 sturdy saves full HP", () => {
  for (const ids of [
    ["cn:6", "cn:6"],
    ["cn:6", "cn:30001", "cn:1"],
    ["cn:6", "cn:6", "cn:1"],
    ["cn:6", "cn:6", "cn:30001"],
  ]) {
    let game = start(["cn:31030", ...ids], ["cn:31030"]);
    for (const id of ids) game = cycle(attach(game, id));
    const legal = actions(game).some((a) => a.kind === "attack" && a.attack === "E0766");
    expect(legal).toBe(ids.length === 3 && ids[1] === "cn:6");
    if (legal) {
      const hit = attack(game, "E0766");
      expect(active(hit, "B").damageCounters).toBe(20);
      expect(hit.players.A.gxUsed).toBe(true);
      expect(active(hit).attachments).toHaveLength(3);
      expect(!!hit.progress.locks.survival).toBe(ids[2] === "cn:30001");
      if (ids[2] === "cn:30001")
        expect(remainingHP(rulesPosition(hit), active(attack(hit, "lethal")))).toBe(10);
    }
  }
  const s = attack(cycle(start(["cn:31030"], ["cn:31022"])), "lethal");
  expect(remainingHP(rulesPosition(s), active(s, "B"))).toBe(10);
  expect(s.events.find((e) => e.type === "damage")?.trace.D6).toBe(230);
});
it("E32 failed trainer check pays nothing", () => {
  const s = auto(
    auto(
      use(
        attack(cycle(start(["cn:31005"], ["cn:209", "cn:881"], [], [], [false])), "E4828"),
        "cn:881",
      ),
    ),
  );
  expect(s.players.B.discard).toEqual(["B:1"]);
  expect(s.events.some((e) => e.type === "trainerUsed")).toBe(false);
});
it("E33 attack discards supporter but does not use quota", () => {
  const game = pass(use(pass(start(["cn:31030"], ["cn:209", "cn:31036"])), "cn:31036"));
  const loan = cold(pick(attack(game, "E3963"), 1));
  expect(auto(loan).players.B.discard).toEqual(["B:1"]);
  const s = auto(pick(attack(cycle(start(["cn:31030", "cn:31036"])), "E1515"), 1));
  expect(s.players.A.discard).toContain("A:1");
  expect(s.players.A.supporterUsed).toBe(false);
});
it("E34 rejects duplicate in batch", () => {
  const s = start(["cn:31007", "cn:9181"]);
  const card = ref(s, "cn:9181");
  expect(
    advanceMatch(
      s,
      command(s, "A", { kind: "attach_batch", cards: [card, card], target: 0 }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
  expect(active(s).attachments).toEqual([]);
});
it("E35 defender chooses Y and Y takes hit", () => {
  const s = attack(cycle(start(["cn:31030"], ["cn:209", "cn:31030"], [], [1])), "E2046");
  expect(currentPrompt(s).seat).toBe("B");
  expect(active(auto(pick(s)), "B").damageCounters).toBe(16);
});
it("E36 keeper cannot decline with ordinary basic", () => {
  const s = challenge(9);
  expect(currentPrompt(s).canDecline).toBe(false);
  expect(
    advanceMatch(
      s,
      command(s, "A", { kind: "placement", active: "", bench: [] }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
});
it("E37 burn cure blocked by stadium", () => {
  const s = auto(
    pass(
      use(
        stadium(
          start(
            ["cn:9100", "cn:31033", "cn:30016"],
            ["cn:209"],
            [],
            [],
            [true],
            [condition("burn", 2)],
          ),
          "cn:31033",
        ),
      ),
    ),
  );
  expect(active(s).conditions.burn).toBeTruthy();
  expect(s.random.cursor).toBe(4);
});
it("E38 instance parameter replacement", () => {
  const s = challenge(11);
  expect(active(s).conditions.exclusive).toMatchObject({
    kind: "confusion",
    selfDamageCounters: 8,
  });
});
it("E39 nightmare places counters without damage event", () => {
  for (const a of [false, true])
    for (const b of [false, true]) {
      let game = use(
        start(
          ["cn:31011", "cn:30016"],
          ["cn:209"],
          [],
          [],
          [a, b],
          [
            { kind: "select_target", side: "self", zone: "active" },
            { kind: "place_counter", count: 14 },
            condition("poison"),
            condition("sleep"),
          ],
        ),
      );
      game = auto(pass(choose(game)));
      if (a && b) expect(currentPrompt(game).kind).toBe("prize");
      else expect(active(auto(game)).damageCounters).toBe(0);
    }
  const s = auto(
    auto(
      pass(
        use(
          start(
            ["cn:31023", "cn:30016"],
            ["cn:9100"],
            [],
            [],
            [false, false],
            [condition("sleep")],
          ),
        ),
      ),
    ),
  );
  expect(active(s, "B").damageCounters).toBe(6);
  expect(s.events.some((e) => e.type === "damage")).toBe(false);
});
it("E40 nine sign pairs and participation blocker", () => {
  const signs: HandSign[] = ["rock", "paper", "scissors"];
  const s = challenge(13);
  for (const [i, a] of signs.entries())
    for (const [j, b] of signs.entries()) {
      const done = step(step(s, "A", { kind: "rps", sign: a }), "B", { kind: "rps", sign: b });
      expect(done.progress.rps[0]?.winner).toBe(i === j ? null : (i - j + 3) % 3 === 1 ? "A" : "B");
    }
  expect(use(cycle(start(["cn:209", "cn:31012"], ["cn:31025"])), "cn:31012").next.type).toBe(
    "action",
  );
});
it("E41 rewrite requires deck", () => {
  const s = use(
    cycle(
      start(
        ["cn:209", "cn:31031", "cn:30016"],
        ["cn:31013"],
        [],
        [],
        [],
        [{ kind: "draw_cards", count: 45 }],
      ),
    ),
  );
  expect(legalActions(s, "A", DEFAULT_RULE_SCRIPTS).some((x) => x.kind === "trainer")).toBe(false);
});
it("E42 poison can be retained by decision", () => {
  const s = challenge(15);
  expect(active(answer(s, { kind: "choose_option", option: 0 })).conditions.poison).toEqual(
    active(s).conditions.poison,
  );
});
it("E43 end turn matrix", () => {
  for (const [a, b, id, seat] of [
    ["cn:31024", "cn:209", "cn:31015", "A"],
    ["cn:31035", "cn:209", "cn:31015", "B"],
    ["cn:31024", "cn:209", "cn:31006", "B"],
    ["cn:31024", "cn:31013", "cn:31015", "A"],
  ] as const) {
    let s = use(cycle(start([a, id], [b, "cn:31015"], [], [], [permutation().slice(0, 42)])), id);
    if (id === "cn:31006") s = auto(pick(s, 1));
    if (b !== "cn:31013")
      s = answer(s, {
        kind: "select_cards",
        cards: currentPrompt(s).options.slice(0, 3).map(String),
      });
    expect(auto(s).current).toBe(seat);
  }
});
it("E44 temple suppresses boomerang", () => {
  const s = pick(attack(stadium(boomerang(), "cn:9632"), "E0083"));
  expect(s.progress.delayed).toEqual([]);
  expect(active(auto(s)).attachments).toHaveLength(2);
});
it("E45 private H selection", () => {
  const s = challenge(18);
  expect(readMatch(s, { role: "player", seat: "B" }, DEFAULT_RULE_SCRIPTS)).toMatchObject({
    prompt: null,
  });
  expect(currentPrompt(pick(s, 2)).reason).toBe("dream");
});
it("E46 predicted lethal target excluded without mutation", () => {
  const s = use(
    evolve(
      cycle(
        start(
          ["cn:31029", "cn:12713", "cn:5", "cn:30016"],
          ["cn:209"],
          [],
          [],
          [],
          [{ kind: "move_hand", destination: "discard", count: "all" }],
        ),
      ),
      "cn:12713",
    ),
  );
  for (const damage of [29, 28]) {
    active(s).damageCounters = damage;
    const copy = clone(s);
    expect(actions(s).some((x) => x.kind === "card_action")).toBe(damage === 28);
    expect(s).toEqual(copy);
  }
});
it("E47 strict admission independent of registration", () => {
  const same = start(["cn:31034"], ["cn:31034"]);
  expect(queryEffectiveAbilities(rulesPosition(same), active(same))).toHaveLength(1);
  const prior = start(["cn:31039"], ["cn:31034"]);
  expect(queryEffectiveAbilities(rulesPosition(prior), active(prior, "B"))).toEqual([]);
  expect(queryEffectiveAbilities(rulesPosition(prior), active(prior))).toHaveLength(1);
  const c = config(["cn:31020", "cn:31021"], ["cn:16275"]);
  c.rules.strictCombinationAdmission = true;
  expect(createMatch(c, DEFAULT_RULE_SCRIPTS).status).toBe("unresolved_ruling");
  c.content.definitions = Object.fromEntries(Object.entries(c.content.definitions).reverse());
  expect(createMatch(c, DEFAULT_RULE_SCRIPTS).status).toBe("unresolved_ruling");
});
