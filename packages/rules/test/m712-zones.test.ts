import { expect, test } from "vitest";
import {
  readMatch,
  restoreMatch,
  queryEffectiveEnergyUnits,
  queryEffectiveMaxHP,
  type AttackSlotDefinition,
  type CardDefinition,
  type EffectNode,
  type ScriptParams,
} from "@open-poke-dojo/engine";
import { basic, identity, observers, order } from "./duel.js";
import {
  attach,
  check,
  dummy,
  G,
  L,
  hit,
  host,
  opt,
  pass,
  pick,
  prompt,
  special,
  testGame,
  cardIndex,
} from "./m71-fixture.js";
const behavior = (id: string, params?: ScriptParams): EffectNode => ({
  kind: "behavior",
  id,
  ...(params ? { params } : {}),
});
const move = (id: string, nodes: EffectNode[], damage = 10): AttackSlotDefinition => ({
  id,
  name: id,
  cost: [],
  damage,
  a5Effect: nodes,
});
const discard = (count: number, side: "self" | "opponent" = "self"): EffectNode => ({
  kind: "move_hand",
  destination: "discard",
  side,
  count,
});
const transfer = (params: ScriptParams) =>
  basic("Transfer", { attacks: [move("route", [behavior("std.transfer-source-energy", params)])] });

test.each([false, true])(
  "fixed transfer preserves whole multi-unit Energy without splitting the card; granular=%s",
  (granular) => {
    const g = testGame(
      [transfer({ count: 1 }), dummy, special],
      [
        attach(special),
        hit("route"),
        prompt((p) => {
          expect(p).toMatchObject({ zone: "attachment", min: 1, max: 1 });
          return { kind: "select_cards", cards: p.options.map(String) };
        }),
        check((s, g) => {
          const forged = structuredClone(s);
          const state = forged.stack.at(-1)?.stepState;
          if (state?.kind !== "behavior") throw Error("missing transfer witness");
          state.data.cards = ["B:0"];
          expect(restoreMatch(forged, g.config, g.scripts).status).not.toBe("restored");
        }),
        host(),
      ],
      { bench: { A: [1] }, granular },
    );
    expect(g.s.players.A.active!.attachments).toHaveLength(0);
    const bench = g.s.players.A.bench[0]!;
    expect(bench.attachments[0]).toMatchObject({
      card: "A:2",
      host: bench.id,
      role: "special_energy",
    });
    expect(queryEffectiveEnergyUnits(g.s, bench)).toHaveLength(3);
    expect(g.s.events.flatMap((e) => (e.type === "attached" ? [e.originZone] : []))).toEqual([
      "hand",
      "attachment",
    ]);
  },
);
test.each([false, true])("all transfer spread=%s preserves physical cards", (spread) => {
  const g = testGame(
    [transfer({ count: "all", ...(spread ? { spread: true } : {}) }), dummy, dummy, G, L],
    [attach(G), pass, pass, attach(L), hit("route"), host(), ...(spread ? [host(1)] : [])],
    { bench: { A: [1, 2] } },
  );
  expect(g.s.players.A.active!.attachments).toHaveLength(0);
  expect(g.s.players.A.bench.map((h) => h.attachments.map((a) => a.card))).toEqual(
    spread ? [["A:3"], ["A:4"]] : [["A:3", "A:4"], []],
  );
});
test("no eligible basic Energy or no Bench settles without empty prompt", () => {
  for (const bench of [[], [1]]) {
    const g = testGame(
      [transfer({ count: 1, basicOnly: true }), dummy, special],
      [attach(special), hit("route")],
      { bench: { A: bench } },
    );
    expect(g.s.players.A.active!.attachments[0]?.card).toBe("A:2");
    expect(g.s.current).toBe("B");
  }
});
const blindUser = basic("Blind", {
  attacks: [move("blind", [behavior("std.blind-discard-hand")])],
});
const handUser = basic("Hand", { attacks: [move("force", [discard(2, "opponent")])] });
test.each([false, true])("face-down choices expose indices only; granular=%s", (granular) => {
  let last = "";
  const g = testGame(
    [blindUser],
    [
      hit("blind"),
      check((s, g) => {
        last = s.players.B.hand.at(-1)!;
        expect(g.prompt("A")).toMatchObject({
          kind: "choose_option",
          options: order(s.players.B.hand.length),
          reason: "blind_hand",
        });
        expect(g.prompt("A").candidates).toBeUndefined();
        for (const view of observers.filter((o) => o.role !== "player" || o.seat !== "B")) {
          const json = JSON.stringify(readMatch(s, view, g.scripts));
          expect(json).not.toContain(last);
          expect(json).not.toContain("searchRef");
        }
      }),
      opt(0),
    ],
    { B: [dummy, G, L], granular, tape: [order(6).reverse()] },
  );
  expect(g.s.players.B.discard).toEqual([last]);
  expect(g.s.events.filter((e) => e.type === "cardsInspected")).toEqual([]);
});
test("opponent sees and chooses own two cards; non-actor projections hide refs during cold restore", () => {
  let selected: string[] = [];
  const g = testGame(
    [handUser],
    [
      hit("force"),
      prompt((p, g) => {
        expect(p).toMatchObject({ kind: "select_cards", zone: "hand", exact: 2, seat: "B" });
        selected = g.s.players.B.hand.slice(0, 2);
        const refs = p.options.slice(0, 2).map(String);
        for (const o of observers.filter((o) => o.role !== "player" || o.seat !== "B")) {
          const json = JSON.stringify(readMatch(g.s, o, g.scripts));
          expect(json).not.toContain(refs[0]!);
          expect(json).not.toContain(selected[0]!);
        }
        return { kind: "select_cards", cards: refs };
      }, "B"),
    ],
    { B: [dummy, G, L] },
  );
  expect(g.s.players.B.discard).toEqual(selected);
  expect(g.s.events.filter((e) => e.type === "cardsInspected")).toEqual([]);
});
const tool = (name: string, mod: "max_hp" | "damage_in", delta: number): CardDefinition => ({
  ...identity(name),
  category: "trainer",
  subtype: "pokemon_tool",
  requires: "none",
  effect: [],
  staticModifiers: [{ kind: mod, scope: "self", delta }],
});
const armor = tool("Armor", "damage_in", -20),
  health = tool("Health", "max_hp", 30);
const strip = basic("Strip", {
  attacks: [
    {
      id: "strip",
      name: "Strip",
      damage: 40,
      cost: [],
      preDamageEffect: [
        {
          kind: "remove_field_card",
          scope: "opponent_active",
          all: true,
          targets: ["pokemon_tool"],
          destination: "discard",
        },
      ],
    },
  ],
});
test.each([false, true])(
  "pre-damage removal recomputes HP and damage, protection=%s",
  (protectedHost) => {
    const defender = basic("Protected", {
      hp: 100,
      staticModifiers: [{ kind: "tool_limit", scope: "self", limit: 2 }],
      ...(protectedHost ? { protections: { preventAttackEffects: true } } : {}),
    });
    const g = testGame(
      [strip],
      [
        pass,
        { handAct: (h, g) => ({ kind: "tool", card: h(cardIndex(g, armor)), target: 0 }) },
        { handAct: (h, g) => ({ kind: "tool", card: h(cardIndex(g, health)), target: 0 }) },
        pass,
        hit("strip"),
      ],
      { B: [defender, armor, health] },
    );
    const e = g.s.players.B.active!;
    expect(queryEffectiveMaxHP(g.s, e)).toBe(protectedHost ? 130 : 100);
    expect(e.damageCounters).toBe(protectedHost ? 2 : 4);
    expect(e.attachments).toHaveLength(protectedHost ? 2 : 0);
  },
);
test("chosen attack only locked; switching out clears that attack effect", () => {
  const rival = basic("Rival", { retreat: 0, attacks: [move("sealed", []), move("free", [])] });
  const switcher: CardDefinition = {
    ...identity("Switch"),
    category: "trainer",
    subtype: "item",
    requires: "none",
    effect: [{ kind: "switch_active", side: "self", target: "active" }],
  };
  const user = basic("Seal", { attacks: [move("lock", [behavior("lock.attack")])] });
  testGame(
    [user],
    [
      hit("lock"),
      opt(0),
      check((_, g) => {
        expect(g.actions()).not.toContainEqual({ kind: "attack", attack: "sealed" });
        expect(g.actions()).toContainEqual({ kind: "attack", attack: "free" });
      }),
      { act: { kind: "retreat", bench: 0, discard: [] } },
      { handAct: (h, g) => ({ kind: "trainer", cards: [h(cardIndex(g, switcher))] }) },
      prompt((p) => ({ kind: "select_target", target: String(p.options[0]) }), "B"),
      check((_, g) => {
        expect(g.actions()).toContainEqual({ kind: "attack", attack: "sealed" });
      }),
    ],
    { B: [rival, dummy, switcher], bench: { B: [1] } },
  );
});
test("count only exact printed attack names in discard and current board", () => {
  const named = basic("Named", {
    attacks: [
      { ...move("named", []), name: "轮唱" },
      { ...move("wing", []), name: "团结之翼" },
    ],
  });
  const near = basic("Near", { attacks: [{ ...move("near", []), name: "团结之翼改" }] });
  const countUser = basic("Count", {
    attacks: [
      move("seed", [discard(2)]),
      {
        id: "wing",
        name: "wing",
        cost: [],
        damage: 0,
        damageExpr: {
          kind: "mul",
          factor: 20,
          expr: {
            kind: "zone_cards",
            side: "self",
            zone: "discard",
            predicate: { kind: "hasAttackName", value: "团结之翼" },
          },
        },
      },
      {
        id: "song",
        name: "song",
        cost: [],
        damage: 0,
        damageExpr: {
          kind: "mul",
          factor: 40,
          expr: {
            kind: "board_count",
            side: "self",
            zone: "board",
            predicate: { kind: "hasAttackName", value: "轮唱" },
          },
        },
      },
    ],
  });
  const g = testGame(
    [countUser, named, named, near],
    [hit("seed"), pick(2), pass, hit("wing"), pass, hit("song")],
    { bench: { A: [1] } },
  );
  expect(g.s.players.B.active!.damageCounters).toBe(7);
});
test("discard recovery reveals only eligible cards and respects maximum", () => {
  const member = basic("Member");
  const user = basic("Recovery", {
    attacks: [
      move("seed", [discard(2)]),
      move("recover", [
        { kind: "recover_discard", destination: "hand", max: 4, filters: ["pokemon"] },
      ]),
    ],
  });
  const g = testGame(
    [user, member, G],
    [
      hit("seed"),
      pick(2),
      pass,
      hit("recover"),
      prompt((p) => {
        expect(p).toMatchObject({ min: 1, max: 1 });
        return { kind: "select_cards", cards: p.options.map(String) };
      }),
    ],
  );
  expect(g.s.players.A.discard).toEqual(["A:2"]);
  expect(g.s.players.A.hand).toContain("A:1");
});
test("attach deck basic and discard energy only to legal targets", () => {
  const user = basic("Attach", {
    attacks: [
      move("deck", [
        { kind: "attach_deck_energy", max: 2, hostZone: "bench", attribute: 5 },
        { kind: "shuffle_deck" },
      ]),
      move("seed", [discard(1)]),
      move("discard", [
        {
          kind: "attach_effect_energy",
          zone: "discard",
          max: 2,
          min: 1,
          target: "source",
          attribute: 1,
        },
      ]),
    ],
  });
  const g = testGame(
    [user, dummy, G],
    [hit("seed"), pick(), pass, hit("discard"), pick(), pass, hit("deck"), pick(2), host(), host()],
    { bench: { A: [1] }, tape: [order(42)] },
  );
  expect(g.s.players.A.active!.attachments[0]?.card).toBe("A:2");
  expect(g.s.players.A.bench[0]!.attachments).toHaveLength(2);
});
test("hand refill leaves already-large hand unchanged; discard-redraw empties before drawing", () => {
  const user = basic("Draw", {
    attacks: [
      move("refill", [{ kind: "draw_cards", side: "self", count: { untilHand: 3 } }]),
      move("reset", [
        { kind: "move_hand", destination: "discard", count: "all" },
        { kind: "draw_cards", side: "self", count: 6 },
      ]),
    ],
  });
  const g = testGame(
    [user],
    [hit("refill"), check((s) => expect(s.players.A.hand).toHaveLength(7)), pass, hit("reset")],
  );
  expect(g.s.players.A.discard).toHaveLength(8);
  expect(g.s.players.A.hand).toHaveLength(6);
});

test("a zero-unit special attachment is not a legal one-Energy transfer", () => {
  const zero: CardDefinition = {
    ...identity("Zero"),
    category: "energy",
    basic: false,
    energyProfile: { units: [[11]] },
    script: "probe.zero",
  };
  const g = testGame([transfer({ count: 1 }), dummy, zero], [attach(zero), hit("route")], {
    bench: { A: [1] },
    scripts: [{ id: "probe.zero", onQueryProvidedEnergy: () => [] }],
  });
  expect(
    queryEffectiveEnergyUnits({ ...g.s, behaviors: g.scripts }, g.s.players.A.active!),
  ).toHaveLength(0);
  expect(g.s.players.A.active!.attachments[0]?.card).toBe("A:2");
  expect(g.s.players.A.bench[0]!.attachments).toHaveLength(0);
});
