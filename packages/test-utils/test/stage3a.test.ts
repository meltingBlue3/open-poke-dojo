import { rulesPosition, DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { it, expect } from "vitest";
import {
  clone,
  handRefs,
  legalActions,
  lookup,
  matchEnergy,
  energyUnits,
  queryEffectiveAbilities,
  queryEffectiveMaxHP,
  queryEffectiveToolLimit,
  queryEffectiveBenchLimit,
  queryAttackDamageModifiers,
  remainingHP,
  restoreMatch,
  replayMatch,
  top,
  applyCondition,
  advanceMatch,
  type MatchState as S,
  type Action,
  type SeatId,
  type EffectNode,
} from "@open-poke-dojo/engine";
import { stage3Content as bundle } from "@open-poke-dojo/test-utils/verification";
import { validateDeck } from "@open-poke-dojo/rules";
import {
  example,
  opening,
  permutation,
  step,
  currentPrompt,
  command,
  trainerAction,
} from "../src/index.js";

const deck = (ids: string[]) => [...ids, ...Array<string>(60 - ids.length).fill("cn:1")];
function start(
  a: string[],
  b = ["cn:9100"],
  ba: number[] = [],
  bb: number[] = [],
  tape: (boolean | number[])[] = [],
  effects: EffectNode[] = [],
) {
  const c = example();
  c.content = clone(bundle);
  c.decks = { A: deck(a), B: deck(b) };
  c.random = { version: "scripted-tape-v1", tape: [true, permutation(), permutation(), ...tape] };
  const item = lookup(c.content, "cn:30016");
  if (effects.length && item.category === "trainer") item.effect = effects;
  return opening(c, ba, bb);
}
const actions = (s: S) => legalActions(s, s.current, DEFAULT_RULE_SCRIPTS);
const act = (s: S, a: Action) => step(s, s.current, a);
const pass = (s: S) => act(s, { kind: "pass" });
const cycle = (s: S) => pass(pass(s));
const ref = (s: S, id: string) =>
  handRefs(s, s.current)[
    s.players[s.current].hand.findIndex((x) => s.instances[x]!.printId === id)
  ]!;
const use = (s: S, id: string) => act(s, trainerAction(s, id));
const attach = (s: S, id: string, target = 0) =>
  act(s, { kind: "attach", card: ref(s, id), target });
const play = (s: S, id: string) => act(s, { kind: "play", card: ref(s, id) });
const stadium = (s: S, id: string) => act(s, { kind: "stadium", card: ref(s, id) });
const evolve = (s: S, id: string, target = 0) =>
  act(s, {
    kind: "evolve",
    card: ref(s, id),
    target,
    ...(id === "cn:212" && ref(s, "cn:30008") ? { candy: ref(s, "cn:30008") } : {}),
  });
const tool = (s: S, id: string, target = 0) => act(s, { kind: "tool", card: ref(s, id), target });
const active = (s: S, a: SeatId = "A") => s.players[a].active!;
function cold(s: S) {
  const r = restoreMatch(clone(s), s.config, DEFAULT_RULE_SCRIPTS);
  expect(r.status).toBe("restored");
  expect(replayMatch(s.config, s.inputs, s, DEFAULT_RULE_SCRIPTS).status).toBe("verified");
  if (r.status !== "restored") throw Error("invalid");
  return r.state;
}
it("uses eight unlimited basic energy types, distinct rainbow units and whole dual cards", () => {
  for (let i = 1; i <= 8; i++)
    expect(validateDeck(["cn:209", ...Array<string>(59).fill("cn:" + i)], bundle)).toBe(true);
  let s = attach(start(["cn:30020", "cn:209", "cn:30001"], ["cn:209"], [1]), "cn:30001");
  expect(energyUnits(rulesPosition(s), active(s))).toEqual([[11], [11]]);
  s = act(s, { kind: "retreat", bench: 0, discard: [0] });
  expect(s.players.A.discard).toHaveLength(1);
  s = attach(start(["cn:209", "cn:30002"]), "cn:30002");
  expect(matchEnergy([1, 2], energyUnits(rulesPosition(s), active(s)))).toBeNull();
});
it("recomputes turbo text and units under Sinnoh", () => {
  let s = attach(start(["cn:30003", "cn:9181", "cn:9632"]), "cn:9181");
  expect(queryAttackDamageModifiers(rulesPosition(s), active(s), active(s, "B")).attacker).toBe(
    -20,
  );
  s = stadium(s, "cn:9632");
  expect(energyUnits(rulesPosition(s), active(s))).toEqual([[11]]);
  expect(queryAttackDamageModifiers(rulesPosition(s), active(s), active(s, "B")).attacker).toBe(0);
});
it("tracks reversal against live prize counts and form", () => {
  const s = evolve(
    cycle(attach(start(["cn:30006", "cn:30007", "cn:12786"]), "cn:12786")),
    "cn:30007",
  );
  expect(energyUnits(rulesPosition(s), active(s))).toEqual([[11]]);
  s.players.B.prizes[0]!.card = null;
  expect(matchEnergy([1, 2, 3], energyUnits(rulesPosition(s), active(s)))).toHaveLength(3);
  s.players.A.prizes[0]!.card = null;
  expect(energyUnits(rulesPosition(s), active(s))).toEqual([[11]]);
});
it.each([false, true])(
  "replaces recycle before discard unless temple suppresses it (%s)",
  (temple) => {
    let s = attach(start(["cn:209", "cn:209", "cn:2542", "cn:9632"], ["cn:209"], [1]), "cn:2542");
    if (temple) s = stadium(s, "cn:9632");
    const card = active(s).attachments[0]!.card;
    s = act(s, { kind: "retreat", bench: 0, discard: [0] });
    expect(s.players.A.hand.includes(card)).toBe(!temple);
    expect(s.events.some((e) => e.type === "cardsDiscarded" && e.cards.includes(card))).toBe(
      temple,
    );
    cold(s);
  },
);
it("switches only on a hand to bench Jet attachment", () => {
  const s = start(["cn:209", "cn:9100", "cn:14368", "cn:30025"], ["cn:209"], [1]);
  expect(top(active(attach(s, "cn:14368", 1)))).toBe("A:1");
  const paid = act(attach(s, "cn:14368"), { kind: "retreat", bench: 0, discard: [0] });
  const done = use(paid, "cn:30025");
  expect(top(active(done))).toBe("A:1");
  expect(done.players.A.bench[0]!.attachments).toHaveLength(1);
});
it("checks ACE SPEC, Prism Star and special copies across categories and prints", () => {
  for (const ids of [
    ["cn:209", "cn:30016", "cn:30017"],
    ["cn:209", "cn:30018", "cn:30018"],
    ["cn:209", "cn:9181", "cn:9181", "cn:9181", "cn:9181", "cn:9181"],
    ["cn:212", "cn:30007"],
  ])
    expect(validateDeck(deck(ids), bundle)).toBe(false);
  const s = use(start(["cn:209", "cn:30018"]), "cn:30018");
  expect(s.players.A.lostZone).toEqual(["A:1"]);
  expect(s.players.A.discard).toEqual([]);
});
it("T11 T12 processes fixed sleep flips independently of poison and burn", () => {
  const effects: EffectNode[] = [
    { kind: "condition", side: "self", spec: { kind: "poison" } },
    { kind: "condition", side: "self", spec: { kind: "burn" } },
    {
      kind: "condition",
      side: "self",
      spec: { kind: "sleep", coinsRequired: 2, headsRequired: 2 },
    },
  ];
  const s = use(
    start(["cn:9100", "cn:30016"], ["cn:209"], [], [], [false, false, true], effects),
    "cn:30016",
  );
  const c = active(s).conditions;
  expect(
    applyCondition(c, { kind: "paralysis" }, { id: "p", source: "test" }, "A", 1),
  ).toMatchObject({
    exclusive: { kind: "paralysis" },
    poison: { counters: 1 },
    burn: { counters: 2 },
  });
  expect(actions(s).some((a) => a.kind === "attack")).toBe(false);
  const done = cold(pass(s));
  expect(active(done).damageCounters).toBe(3);
  expect(done.random.cursor).toBe(6);
  expect(done.events.filter((e) => e.type === "checkup").at(-1)?.unawakened).toEqual([
    active(s).id,
  ]);
});
it("T07 confusion tails places counters and ends turn without attack use", () => {
  const s = use(
    cycle(
      attach(
        start(
          ["cn:209", "cn:30016"],
          ["cn:209"],
          [],
          [],
          [false],
          [{ kind: "condition", side: "self", spec: { kind: "confusion" } }],
        ),
        "cn:1",
      ),
    ),
    "cn:30016",
  );
  const done = act(s, { kind: "attack", attack: "D0033" });
  expect(active(done).damageCounters).toBe(3);
  expect(done.current).toBe("B");
  expect(done.events.some((e) => e.type === "attack")).toBe(false);
});
it("T15 ownerless checkup KO settles before T0", () => {
  const s = pass(
    use(
      start(
        ["cn:209", "cn:30016", "cn:209"],
        ["cn:209"],
        [2],
        [],
        [],
        [{ kind: "condition", side: "self", spec: { kind: "poison", counters: 6 } }],
      ),
      "cn:30016",
    ),
  );
  expect(s.events.find((e) => e.type === "knockout")).toMatchObject({ origin: "checkup" });
  expect(currentPrompt(s).seat).toBe("B");
  const done = step(step(cold(s), "B", { kind: "prize", slot: 0 }), "A", {
    kind: "promote",
    bench: 0,
  });
  expect(done.turn).toBe(2);
});
it("T14 steel wing reduces the next opponent hit and expires", () => {
  let s = pass(attach(start(["cn:30003"], ["cn:30003"]), "cn:1"));
  s = pass(attach(s, "cn:1"));
  s = act(s, { kind: "attack", attack: "steel" });
  expect(s.modifiers).toHaveLength(1);
  s = act(s, { kind: "attack", attack: "steel" });
  expect(active(s).damageCounters).toBe(1);
  expect(s.modifiers.map((m) => m.owner)).toEqual(["B"]);
});
it("clears plasma lock on switching or evolution", () => {
  const s = pass(
    act(
      cycle(attach(start(["cn:30004", "cn:30005", "cn:209", "cn:9002"], ["cn:9100"], [2]), "cn:1")),
      {
        kind: "attack",
        attack: "plasma",
      },
    ),
  );
  expect(actions(s).some((a) => a.kind === "attack")).toBe(false);
  expect(evolve(s, "cn:30005").modifiers).toEqual([]);
  expect(switchFirst(s).modifiers).toEqual([]);
});
it("E22 E23 resolves hand evolution by slot and pops real layers only", () => {
  let s = start(["cn:30006", "cn:30008", "cn:212"], ["cn:16257", "cn:30006", "cn:30007"], [], [1]);
  expect(actions(s).some((a) => a.kind === "evolve")).toBe(false);
  s = pass(cycle(s));
  s = pass(evolve(s, "cn:30007", 1));
  s = evolve(s, "cn:212");
  expect(active(s).layers).toHaveLength(2);
  expect(queryEffectiveAbilities(rulesPosition(s), active(s))[0]?.id).toBe("F0615");
  expect(queryEffectiveAbilities(rulesPosition(s), active(s, "B"))[0]?.id).toBe("F0361");
  s = step(cold(s), "A", { kind: "choose_option", option: 1 });
  expect(s.players.B.bench[0]).toMatchObject({ formGeneration: 3, layers: [{ card: "B:1" }] });
  expect(s.players.B.hand).toContain("B:2");
});
it("suppresses rule boxes by source slot and Flutter Mane by active position", () => {
  const s = start(["cn:16275", "cn:30022"], ["cn:16257"], [1]);
  expect(queryEffectiveAbilities(rulesPosition(s), active(s, "B"))).toEqual([]);
  expect(queryEffectiveToolLimit(rulesPosition(s), s.players.A.bench[0]!)).toBe(4);
});
it("M06 preserves printed identities through changes of role", () => {
  let s = start(["cn:30020", "cn:1688", "cn:504", "cn:13066", "cn:30024"]);
  s = act(s, { kind: "role", target: 0, card: ref(s, "cn:1688") });
  expect(energyUnits(rulesPosition(s), active(s))).toEqual([[4], [4]]);
  s = use(s, "cn:30024");
  expect(energyUnits(rulesPosition(s), active(s))).toEqual([]);
  expect(s.players.A.discard).toContain("A:1");
  s = act(s, { kind: "role", target: 0, card: ref(s, "cn:504") });
  expect(active(s).attachments[0]?.role).toBe("pokemon_tool");
  s = play(s, "cn:13066");
  expect(remainingHP(rulesPosition(s), s.players.A.bench[0]!)).toBe(60);
  expect(act(s, { kind: "discard_self", target: 1 }).players.A.discard).toContain("A:3");
});
it("M09 consumes an extra personal turn and resumes ordinary order", () => {
  const s = cold(pass(use(start(["cn:209", "cn:30023"]), "cn:30023")));
  expect(s.current).toBe("A");
  expect(s.players.A.personalTurns).toBe(2);
  expect(pass(s).current).toBe("B");
});

function switchFirst(s: S) {
  const prompt = use(s, "cn:9002");
  return step(prompt, s.current, {
    kind: "select_target",
    target: String(currentPrompt(prompt).options[0]),
  });
}
it("M07 pauses on suppression and recalculates HP after three chosen tools leave", () => {
  let s = start(
    ["cn:30022", "cn:30021", "cn:30021", "cn:30021", "cn:30021"],
    ["cn:209", "cn:16257", "cn:9002"],
    [],
    [1],
  );
  for (let n = 0; n < 4; n++) s = tool(s, "cn:30021");
  expect(queryEffectiveMaxHP(rulesPosition(s), active(s))).toBe(320);
  s = cold(switchFirst(pass(s)));
  expect(currentPrompt(s)).toMatchObject({ kind: "overflow", seat: "A", exact: 3 });
  expect(
    advanceMatch(s, command(s, "A", { kind: "overflow", indices: [1, 1, 2] }), DEFAULT_RULE_SCRIPTS)
      .status,
  ).toBe("rejected");
  s = step(s, "A", { kind: "overflow", indices: [0, 1, 3] });
  expect(queryEffectiveMaxHP(rulesPosition(s), active(s))).toBe(170);
  expect(active(s).attachments[0]?.card).toBe("A:3");
});
it("M08 shrinks the former stadium owner first with independent cold choices", () => {
  const line = ["cn:30019", "cn:209", "cn:209", "cn:209", "cn:209", "cn:9100"];
  const bench = [1, 2, 3, 4, 5];
  let s = start(
    [...line, "cn:18777", "cn:1", "cn:1", "cn:1", "cn:1", "cn:1", "cn:1", "cn:9100"],
    [...line, "cn:9100", "cn:1", "cn:1", "cn:1", "cn:1", "cn:1", "cn:1", "cn:11005"],
    bench,
    bench,
  );
  s = stadium(s, "cn:18777");
  expect(queryEffectiveBenchLimit(rulesPosition(s), "A")).toBe(8);
  s = play(pass(play(s, "cn:9100")), "cn:9100");
  s = stadium(s, "cn:11005");
  expect(s.pendingOverflows.map((x) => x.seat)).toEqual(["A", "B"]);
  expect(actions(s)).toEqual([]);
  s = cold(step(cold(s), "A", { kind: "overflow", indices: [0, 5] }));
  expect(currentPrompt(s)).toMatchObject({ seat: "B", exact: 2 });
  s = step(s, "B", { kind: "overflow", indices: [1, 3] });
  expect(s.window).toBe("M");
  expect(s.players.B.bench).toHaveLength(4);
  expect(s.players.A.discard).toContain("A:6");
});
it("M05 rejects duplicate part numbers and settles four physical cards as one KO", () => {
  const parts = ["cn:30011", "cn:30012", "cn:30013", "cn:30014"];
  const setup = (parts: string[]) =>
    use(
      cycle(
        start(
          ["cn:209", ...parts, "cn:9001", "cn:9002"],
          ["cn:209", "cn:30016"],
          [],
          [],
          [],
          [{ kind: "condition", side: "opponent", spec: { kind: "poison", counters: 30 } }],
        ),
      ),
      "cn:9001",
    );
  const duplicate = setup(["cn:30011", "cn:30015", "cn:30013", "cn:30014"]);
  expect(actions(duplicate).some((a) => a.kind === "assemble")).toBe(false);
  expect(
    advanceMatch(
      duplicate,
      command(duplicate, "A", { kind: "assemble", group: "union", parts: [0, 1, 2, 3] }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
  let s = setup(parts);
  s = act(
    s,
    actions(s).find((a) => a.kind === "assemble")!,
  );
  expect(s.players.A.bench[0]?.layers[0]?.cards).toHaveLength(4);
  // Research discarded the initial Switch. Attach a basic and retreat.
  s = act(attach(s, "cn:1"), { kind: "retreat", bench: 0, discard: [0] });
  s = pass(use(pass(s), "cn:30016"));
  expect(currentPrompt(s).exact).toBe(3);
  expect(s.events.filter((e) => e.type === "knockout")).toHaveLength(1);
  expect(s.players.A.discard).toEqual(expect.arrayContaining(["A:1", "A:2", "A:3", "A:4"]));
  s = step(cold(s), "B", { kind: "prize", slots: [0, 1, 2] });
  expect(currentPrompt(s).kind).toBe("promote");
});
it.each(["native", "grant", "attack", "remove"])("E18 player VSTAR usage via %s", (mode) => {
  const initial = start(
    ["cn:30009", "cn:10234", "cn:11000", "cn:30024"],
    ["cn:209", "cn:30016"],
    [],
    [],
    [permutation().slice(0, 44)],
    [{ kind: "condition", side: "opponent", spec: { kind: "poison" } }],
  );
  let s = mode === "remove" ? initial : attach(initial, "cn:1");
  s = pass(use(pass(s), "cn:30016"));
  s = tool(evolve(s, "cn:10234"), "cn:11000");
  if (mode === "remove") {
    s = use(s, "cn:30024");
    expect(active(s).attachments).toEqual([]);
    expect(s.players.A.vstarUsed).toBe(false);
    return;
  }
  expect(actions(s).filter((a) => a.kind === "ability")).toHaveLength(2);
  if (mode === "grant") {
    s = cold(act(s, { kind: "ability", target: 0, slot: "T0548", attachment: 1 }));
    s = step(s, "A", { kind: "select_cards", cards: [String(currentPrompt(s).options[0])] });
    expect(s.events.find((e) => e.type === "power")).toMatchObject({
      sourceCardId: "A:2",
      grantAttachmentId: expect.any(String),
    });
    expect(s.players.A.deckEpoch).toBe(2);
  } else if (mode === "native") {
    s = act(s, { kind: "ability", target: 0, slot: "V0020" });
    expect(active(s).damageCounters).toBe(0);
  } else s = act(s, { kind: "attack", attack: "v-attack" });
  expect(s.players.A.vstarUsed).toBe(true);
  expect(
    actions(s).some(
      (a) => a.kind === "ability" || (a.kind === "attack" && a.attack === "v-attack"),
    ),
  ).toBe(false);
});
it("uses Ultra Ball through a paid pause and resolves Flutter Mane A5", () => {
  let s = start(
    ["cn:16275", "cn:881", "cn:30001", "cn:1", "cn:1", "cn:1", "cn:1"],
    ["cn:9100", "cn:209"],
    [],
    [1],
    [permutation().slice(0, 46)],
  );
  s = use(s, "cn:881");
  s = step(s, "A", { kind: "select_cards", cards: handRefs(s, "A").slice(3, 5) });
  s = step(cold(s), "A", { kind: "select_cards", cards: [] });
  s = attach(cycle(attach(s, "cn:30001")), "cn:1");
  s = act(s, { kind: "attack", attack: "E0030" });
  expect(active(s, "B").damageCounters).toBe(9);
  s = step(cold(s), "A", { kind: "allocate_counters", allocations: [2] });
  expect(s.players.B.bench[0]?.damageCounters).toBe(2);
});

it("anchors a turn deadline across an intervening extra turn", () => {
  const s = use(start(["cn:209", "cn:30016", "cn:30023"]), "cn:30023");
  // Install a declarative modifier in a separate content configuration.
  const t = use(
    use(
      start(
        ["cn:209", "cn:30016", "cn:30023"],
        ["cn:209"],
        [],
        [],
        [],
        [
          {
            kind: "modifier",
            side: "opponent",
            modifier: {
              scope: "entity",
              kind: "cannot_attack",
              value: 1,
              duration: "until_end_of_opponent_next_turn",
            },
          },
        ],
      ),
      "cn:30023",
    ),
    "cn:30016",
  );
  expect(s.extraTurnQueue).toEqual(["A"]);
  const extra = pass(t);
  expect(extra.modifiers[0]?.expires).toEqual({ seat: "B", turn: 1 });
  const blocked = attach(pass(extra), "cn:1");
  expect(actions(blocked).some((a) => a.kind === "attack")).toBe(false);
  expect(pass(blocked).modifiers).toEqual([]);
});
it("paralysis prevents attack and clears only after the affected turn", () => {
  const s = pass(
    use(
      start(
        ["cn:209", "cn:30016"],
        ["cn:209"],
        [],
        [],
        [],
        [{ kind: "condition", side: "opponent", spec: { kind: "paralysis" } }],
      ),
      "cn:30016",
    ),
  );
  const blocked = attach(s, "cn:1");
  expect(active(s, "B").conditions.exclusive?.kind).toBe("paralysis");
  expect(actions(blocked).some((a) => a.kind === "attack")).toBe(false);
  expect(active(pass(blocked), "B").conditions.exclusive).toBeNull();
});
it("returns recycle on checkup KO but never when lost from hand", () => {
  const s = attach(
    start(
      ["cn:209", "cn:2542", "cn:2542", "cn:30016", "cn:209"],
      ["cn:209"],
      [4],
      [],
      [true],
      [
        { kind: "move_hand", destination: "discard", count: "all" },
        { kind: "condition", side: "self", spec: { kind: "burn", counters: 6 } },
      ],
    ),
    "cn:2542",
  );
  const done = use(s, "cn:30016");
  expect(done.players.A.discard).toContain("A:2");
  expect(done.players.A.hand).not.toContain("A:2");
  const ko = pass(done);
  expect(ko.players.A.hand).toContain("A:1");
  expect(ko.players.A.discard).not.toContain("A:1");
});
it("M04 removes the actual Candy layer and creates a fresh form", () => {
  const s = evolve(
    cycle(
      start(
        ["cn:30006", "cn:30008", "cn:212"],
        ["cn:209", "cn:30016"],
        [],
        [],
        [],
        [{ kind: "behavior", id: "devolve" }],
      ),
    ),
    "cn:212",
  );
  const done = use(pass(s), "cn:30016");
  expect(active(done).layers.map((l) => l.cards)).toEqual([["A:0"]]);
  expect(active(done).formGeneration).toBe(3);
  expect(done.players.A.hand).toContain("A:2");
});
it("Shedinja reduces a knockout prize and the doll gives none", () => {
  let s = start(["cn:209", "cn:504", "cn:209"], ["cn:209"], [2]);
  s = act(s, { kind: "role", target: 0, card: ref(s, "cn:504") });
  active(s).damageCounters = 6;
  s = pass(s);
  expect(s.events.find((e) => e.type === "knockout")).toMatchObject({ prizes: 0 });
  expect(currentPrompt(s).kind).toBe("promote");
  const doll = start(["cn:209", "cn:14772"], ["cn:209"], [1]);
  doll.players.A.bench[0]!.damageCounters = 12;
  expect(pass(doll).events.find((e) => e.type === "knockout")).toMatchObject({ prizes: 0 });
});

it("isolates flagged combinations before any opening draw", () => {
  const c = example();
  c.content = clone(bundle);
  c.content.unresolvedCombinations = [
    [lookup(bundle, "cn:16257").definitionId, lookup(bundle, "cn:212").definitionId],
  ];
  c.decks.A = deck(["cn:16257"]);
  expect(opening(c).window).toBe("M");
  c.decks.B = deck(["cn:209", "cn:212"]);
  expect(() => opening(c)).toThrow("unresolved combination");
});
it.each([false, true])("T06 external success %s determines whether confusion flips", (success) => {
  const c = example();
  c.content = clone(bundle);
  c.decks.A = deck(["cn:209", "cn:30016"]);
  const user = lookup(c.content, "cn:209"),
    item = lookup(c.content, "cn:30016");
  if (user.category !== "pokemon" || item.category !== "trainer") throw Error("fixture");
  user.attacks[0]!.script = "verify.declaration";
  item.effect = [{ kind: "condition", side: "self", spec: { kind: "confusion", counters: 6 } }];
  c.random = {
    version: "scripted-tape-v1",
    tape: [true, permutation(), permutation(), success, true],
  };
  const s = use(cycle(attach(opening(c), "cn:1")), "cn:30016");
  const done = act(s, { kind: "attack", attack: "D0033" });
  expect(done.random.cursor).toBe(success ? 5 : 4);
  expect(active(done, "B").damageCounters).toBe(success ? 2 : 0);
  expect(active(done).conditions.exclusive?.kind).toBe("confusion");
});
it("applies the Double Turbo reduction before weakness and drops its modifier on detach", () => {
  let s = cycle(attach(start(["cn:30003", "cn:9181", "cn:30024"]), "cn:9181"));
  s = act(s, { kind: "attack", attack: "steel" });
  expect(active(s, "B").damageCounters).toBe(2);
  s = use(pass(s), "cn:30024");
  expect(s.modifiers).toEqual([]);
});
