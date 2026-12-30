import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  advanceMatch,
  lookup,
  validateDeck,
  queryEffectiveRetreat,
  queryAttackDamageModifiers,
  type CardDefinition,
  type EffectNode,
  type MatchState,
  type RuleTag,
} from "@open-poke-dojo/engine";
import { currentPrompt, command, opening, permutation } from "../src/index.js";
import {
  actions,
  active,
  act,
  answer,
  attack,
  cycle,
  cold,
  config,
  pass,
  ref,
  use,
  stadium,
  tool,
} from "./scenarios.js";

const [factory, space, hearth, swell, board, band] = [
  "cn:248",
  "cn:576",
  "cn:3194",
  "cn:3463",
  "cn:229",
  "cn:884",
] as const;
const activate = { kind: "use_stadium" } as const;
const ids = (s: MatchState, zone: string[]) => zone.map((c) => s.instances[c]!.printId);
function setup(
  hand: string[],
  opts: {
    other?: string[];
    tail?: string[];
    tape?: (number | boolean)[];
    nodes?: EffectNode[];
  } = {},
) {
  const c = config(
    hand,
    opts.other ?? ["cn:209"],
    (opts.tape ?? []).map((n) => (typeof n === "boolean" ? n : permutation().slice(0, n))),
    opts.nodes,
  );
  c.rules.granular = false;
  for (const file of [
    "GC-001811",
    "GC-001350",
    "GC-001757",
    "GC-001783",
    "GC-001752",
    "GC-001632",
  ]) {
    const { prints, revisions } = JSON.parse(
      readFileSync(
        new URL("../../../content/source/cards/" + file + ".json", import.meta.url),
        "utf8",
      ),
    ) as { prints: { printId: string }[]; revisions: { definition: CardDefinition }[] };
    const d = revisions[0]!.definition;
    c.content.definitions[d.gameplayId] = d;
    for (const { printId } of prints)
      c.content.prints[printId] = { printId, gameplayId: d.gameplayId };
  }
  if (opts.tail) c.decks.A.splice(18, opts.tail.length, ...opts.tail);
  return c;
}
const select = (s: MatchState, ...cards: string[]) => answer(s, { kind: "select_cards", cards });
const reject = (s: MatchState, ...cards: string[]) =>
  expect(
    advanceMatch(s, command(s, s.current, { kind: "select_cards", cards }), DEFAULT_RULE_SCRIPTS)
      .status,
  ).toBe("rejected");
const candidates = (s: MatchState) =>
  currentPrompt(s).candidates!.filter((c) => currentPrompt(s).options.includes(c.searchRef));

it("Heat Factory accepts only printed Fire in hand, draws up to three, and grants an independent use to each player", () => {
  const c = setup(["cn:209", factory, "cn:2", "cn:30002", "cn:2"], { other: ["cn:209", "cn:2"] });
  let s = stadium(opening(c), factory);
  s = cold(act(s, activate));
  expect(currentPrompt(s)).toMatchObject({
    zone: "hand",
    exact: 1,
    filterDesc: "fire_energy_cost",
  });
  expect(currentPrompt(s).options).toHaveLength(2);
  reject(s, ref(s, "cn:30002"));
  const before = s.players.A.hand.length;
  s = cold(select(s, ref(s, "cn:2")));
  expect(s.players.A.hand).toHaveLength(before + 2);
  expect(ids(s, s.players.A.discard)).toEqual(["cn:2"]);
  expect(actions(s)).not.toContainEqual(activate);
  s = pass(s);
  expect(actions(s)).toContainEqual(activate);
  s = cold(select(act(s, activate), ref(s, "cn:2")));
  expect(ids(s, s.players.B.discard)).toEqual(["cn:2"]);
  expect(actions(pass(s))).toContainEqual(activate);
  expect(
    actions(stadium(opening(setup(["cn:209", factory, "cn:30002"])), factory)),
  ).not.toContainEqual(activate);
});

it.each([0, 1, 2])(
  "Heat Factory with %i cards remaining discards Fire and draws only what remains",
  (left) => {
    const c = setup(["cn:209", factory, "cn:30016", "cn:2"], {
      nodes: [{ kind: "behavior", id: "mill.deck", params: { side: "self", count: 46 - left } }],
    });
    let s = stadium(use(opening(c)), factory);
    expect(s.players.A.deck).toHaveLength(left);
    const before = s.players.A.hand.length;
    s = act(s, activate);
    s = cold(select(s, ref(s, "cn:2")));
    expect(s.players.A.hand).toHaveLength(before - 1 + left);
    expect(s.players.A.deck).toHaveLength(0);
    expect(s.result).toBeNull();
  },
);

it("a different Stadium can activate on the same turn: Ultra Space reveals one Ultra Beast to hand; Giant Hearth searches up to two Fire", () => {
  const c = setup(["cn:209", space], { other: ["cn:209", hearth], tape: [45, 43] });
  lookup(c.content, "cn:9101").ruleTags = ["ultra_beast"];
  c.decks.B.splice(18, 4, "cn:9101", "cn:2", "cn:2", "cn:30002");
  let s = pass(stadium(opening(c), space));
  s = cold(act(s, activate));
  expect(candidates(s).map((c) => c.print)).toEqual(["cn:9101"]);
  s = cold(select(s, candidates(s)[0]!.searchRef));
  expect(ids(s, s.players.B.hand)).toContain("cn:9101");
  expect(s.players.B.bench).toHaveLength(0);
  expect(actions(s)).not.toContainEqual(activate);
  s = stadium(s, hearth);
  expect(ids(s, s.players.A.discard)).toEqual([space]);
  s = cold(act(s, activate));
  s = cold(select(s, ref(s, "cn:1")));
  const fires = candidates(s);
  expect(fires.map((c) => c.print)).toEqual(["cn:2", "cn:2"]);
  const wrong = currentPrompt(s).candidates!.find((c) => c.print === "cn:30002")!.searchRef;
  reject(s, wrong);
  s = cold(select(s, ...fires.map((c) => c.searchRef)));
  expect(ids(s, s.players.B.hand).filter((id) => id === "cn:2")).toHaveLength(2);
  expect(s.events.filter((e) => e.type === "cardsRevealed")).toHaveLength(2);
  expect(s.players.B.deckEpoch).toBe(3);
});

it("hidden matching is optional; failed search shuffles even when no Ultra Beast is found", () => {
  let s = stadium(opening(setup(["cn:209", space], { tape: [46] })), space);
  s = act(s, activate);
  expect(candidates(s)).toEqual([]);
  expect(currentPrompt(s)).toMatchObject({ allowZero: true, min: 0 });
  s = cold(select(s));
  expect(s.players.A.deckEpoch).toBe(2);
  expect(actions(s)).not.toContainEqual(activate);
});

it("Chaotic Swell drops both owners' Stadiums without applying incoming effects and exhausts the play", () => {
  for (const [start, incoming] of [
    [swell, factory],
    [swell, space],
    [factory, swell],
  ] as const) {
    let s = pass(
      stadium(
        opening(setup(["cn:209", start], { other: ["cn:209", incoming, hearth, "cn:2"] })),
        start,
      ),
    );
    s = cold(stadium(s, incoming));
    expect(s.players.B.stadiumPlayed).toBe(true);
    expect(actions(s).some((a) => a.kind === "stadium" || a.kind === "use_stadium")).toBe(false);
    if (start === factory) {
      expect(ids(s, s.players.A.lostZone)).toEqual([factory]);
      expect(s.instances[s.stadium!.card]!.printId).toBe(swell);
    } else {
      expect(s.stadium).toBeNull();
      expect(ids(s, s.players.A.discard)).toEqual([swell]);
      expect(ids(s, incoming === factory ? s.players.B.lostZone : s.players.B.discard)).toEqual([
        incoming,
      ]);
    }
  }
  const s = pass(stadium(opening(setup(["cn:209", swell], { other: ["cn:209", swell] })), swell));
  expect(actions(s).some((a) => a.kind === "stadium")).toBe(false);
});

it("Prism Star replacement applies to milling and paying a hand cost; different Prism Star names coexist but alternate prints of one name cannot", () => {
  const cm = setup(["cn:209", "cn:30016"], {
    nodes: [{ kind: "behavior", id: "mill.deck", params: { side: "self", count: 1 } }],
  });
  cm.decks.A[14] = factory;
  const m = cold(use(opening(cm)));
  expect(ids(m, m.players.A.lostZone)).toEqual([factory]);
  expect(ids(m, m.players.A.discard)).not.toContain(factory);
  let s = stadium(opening(setup(["cn:209", factory, hearth], { tape: [46] })), hearth);
  s = act(s, activate);
  s = cold(select(s, ref(s, factory)));
  expect(ids(s, s.players.A.lostZone)).toEqual([factory]);
  expect(currentPrompt(s).zone).toBe("deck");
  s = cold(select(s));
  expect(ids(s, s.players.A.discard)).not.toContain(factory);
  const c = setup(["cn:209", factory, "cn:31017"]);
  const alt = "cn:99999";
  c.content.prints[alt] = { ...c.content.prints[factory]!, printId: alt };
  expect(validateDeck(c.decks.A, c.content, c.rules)).toBe(true);
  for (const [a, b] of [
    [factory, alt],
    [alt, factory],
  ]) {
    c.decks.A[1] = a!;
    c.decks.A[2] = b!;
    expect(validateDeck(c.decks.A, c.content, c.rules)).toBe(false);
  }
});

it("Giant Hearth may discard with an empty deck, without looking at or shuffling an empty pile", () => {
  const c = setup(["cn:209", hearth, "cn:30016", "cn:1"], {
    nodes: [{ kind: "behavior", id: "mill.deck", params: { side: "self", count: 46 } }],
  });
  let s = stadium(use(opening(c)), hearth);
  const epoch = s.players.A.deckEpoch;
  s = act(s, activate);
  s = cold(select(s, ref(s, "cn:1")));
  expect(s.players.A.deck).toHaveLength(0);
  expect(s.players.A.deckEpoch).toBe(epoch);
  expect(s.next.type).toBe("action");
  expect(actions(s)).not.toContainEqual(activate);
});

it("taking a Prism Star as a prize is not a discard and does not automatically send it to the Lost Zone", () => {
  const c = setup(["cn:31030"], { other: ["cn:209", "cn:209"] });
  c.decks.A[7] = factory;
  const s = attack(cycle(opening(c, [], [1])), "lethal");
  const taken = cold(answer(s, { kind: "prize", slots: [0] }));
  expect(ids(taken, taken.players.A.hand)).toContain(factory);
  expect(taken.players.A.lostZone).toEqual([]);
});

it.each(["sleep", "paralysis"] as const)(
  "Escape Board permits retreat under %s but does not enable attacks or override retreat locks",
  (kind) => {
    const condition: EffectNode = { kind: "condition", side: "self", spec: { kind } };
    function prepare(locks = false) {
      const nodes: EffectNode[] = [condition];
      if (locks)
        nodes.push({
          kind: "modifier",
          side: "self",
          modifier: {
            kind: "cannot_retreat",
            scope: "entity",
            value: 1,
            duration: "until_end_of_own_turn",
          },
        });
      const c = setup(["cn:9100", board, "cn:209", "cn:30016", "cn:31003"], { nodes });
      const host = lookup(c.content, "cn:9100");
      if (host.category !== "pokemon") throw Error("fixture");
      host.attacks = [{ id: "free", name: "测试", cost: [], damage: 10 }];
      host.retreat = 1;
      lookup(c.content, "cn:31003").stadiumRule = "suppress_tools";
      return cycle(opening(c, [2]));
    }
    const pre = tool(prepare(), board);
    expect(actions(pre)).toContainEqual({ kind: "attack", attack: "free" });
    const s = cold(use(pre));
    expect(queryEffectiveRetreat(s, active(s))).toBe(0);
    expect(actions(s).filter((a) => a.kind === "attack")).toEqual([]);
    expect(actions(s)).toContainEqual({ kind: "retreat", bench: 0, discard: [] });
    const r = cold(act(s, { kind: "retreat", bench: 0, discard: [] }));
    expect(r.players.A.bench[0]!.conditions.exclusive).toBeNull();
    expect(r.players.A.retreated).toBe(true);
    expect(actions(stadium(s, "cn:31003")).some((a) => a.kind === "retreat")).toBe(false);
    expect(actions(cold(use(tool(prepare(true), board)))).some((a) => a.kind === "retreat")).toBe(
      false,
    );
  },
);

it.each([
  ["GX", true],
  ["EX", true],
  ["V", false],
  ["ex", false],
] as const)(
  "Choice Band checks opposing Active %s and applies its bonus before weakness and resistance",
  (trait, enabled) => {
    const c = setup(["cn:9100", band, "cn:31003"], { other: ["cn:9101", "cn:9102"] });
    const u = lookup(c.content, "cn:9100"),
      d = lookup(c.content, "cn:9101"),
      b = lookup(c.content, "cn:9102");
    if (u.category !== "pokemon" || d.category !== "pokemon") throw Error("fixture");
    u.attribute = 2;
    u.attacks = [{ id: "hit", name: "测试", cost: [], damage: 20 }];
    d.hp = 200;
    d.weakness = { attribute: 2, factor: 2 };
    d.resistance = { attribute: 2, amount: 10 };
    d.ruleTags = [trait as RuleTag];
    b.ruleTags = ["GX"];
    lookup(c.content, "cn:31003").stadiumRule = "suppress_tools";
    const s = tool(cycle(opening(c, [], [1])), band);
    expect(queryAttackDamageModifiers(s, active(s), s.players.B.bench[0]!).attacker).toBe(0);
    const suppressed = stadium(s, "cn:31003");
    expect(
      queryAttackDamageModifiers(suppressed, active(suppressed), active(suppressed, "B")).attacker,
    ).toBe(0);
    const hit = cold(attack(s, "hit")).events.find((e) => e.type === "damage");
    expect(hit).toMatchObject({
      trace: {
        D1: 20,
        D2: enabled ? 50 : 20,
        D3: enabled ? 100 : 40,
        D4: enabled ? 90 : 30,
        D6: enabled ? 90 : 30,
      },
    });
  },
);
