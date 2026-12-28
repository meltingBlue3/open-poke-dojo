import {
  checkInvariants,
  restoreMatch,
  type CardDefinition,
  type CardScript,
  type EffectNode,
  type MatchState,
} from "@open-poke-dojo/engine";
import { expect, test } from "vitest";
import { basic, duel, identity, slot } from "./duel.js";

const entry: CardScript = {
  id: "test.entry",
  didMoveToActive: () => ({
    kind: "effects",
    nodes: [{ kind: "optional", nodes: [{ kind: "draw_cards", count: 1 }] }],
  }),
};

function enter(script: CardScript) {
  const g = duel({
    A: [
      basic("lead", { retreat: 0 }),
      basic("entrant", { abilities: [slot(script.id, "entity")] }),
    ],
    B: [basic("opponent")],
    bench: { A: [1] },
    scripts: [script],
  });
  g.act({ kind: "retreat", bench: 0, discard: [] });
  return g;
}
test("declining an entry consumes neither the entity quota nor another decision", () => {
  const g = enter(entry);
  expect(g.prompt("A").kind).toBe("choose_option");
  g.decide("A", { kind: "choose_option", option: 0 });
  expect(g.s.next.type).toBe("action");
  expect(g.s.players.A.entityAbilityUsed).toEqual([]);
  g.audit();
});

test("two entry facts in one action re-offer only the declined slot and run mandatory slots once", () => {
  const draw: CardScript = {
    id: "test.draw",
    priority: 1,
    didMoveToActive: () => ({ kind: "effects", nodes: [{ kind: "draw_cards", count: 2 }] }),
  };
  const mark: CardScript = {
    id: "test.mark",
    priority: 2,
    didMoveToActive: () => ({ kind: "host_counters", source: "ability", count: 1 }),
  };
  const scripts = [entry, draw, mark];
  const swap: EffectNode = { kind: "switch_active", side: "self", target: "active" };
  const item: CardDefinition = {
    ...identity("three switches"),
    category: "trainer",
    subtype: "item",
    requires: "none",
    effect: [swap, swap, swap],
  };
  const g = duel({
    A: [
      basic("lead"),
      basic("entrant", { abilities: scripts.map((s) => slot(s.id, "entity")) }),
      item,
    ],
    B: [basic("opponent")],
    bench: { A: [1] },
    scripts,
  });
  const deck = g.s.players.A.deck.length;
  const usage = (s: CardScript) => g.s.players.A.active!.id + "/" + s.id;
  g.act({ kind: "trainer", cards: [g.hand(0)] });
  for (let i = 0; i < 3; i++)
    g.decide("A", { kind: "select_target", target: String(g.prompt("A").options[0]) });
  expect(g.s.triggers[0]!.offered).toEqual([usage(entry)]);
  expect(g.s.triggers.at(-1)!.offered).toBeUndefined();
  expect(g.s.players.A.entityAbilityUsed).toEqual([]);
  g.audit();
  g.decide("A", { kind: "choose_option", option: 0 });
  expect(g.s.players.A.entityAbilityUsed).toEqual([usage(draw), usage(mark)]);
  expect(g.s.players.A.active!.damageCounters).toBe(1);
  expect(g.s.players.A.deck.length).toBe(deck - 2);
  expect(g.prompt("A").kind).toBe("choose_option");
  g.audit();
  g.decide("A", { kind: "choose_option", option: 1 });
  expect(g.s.players.A.entityAbilityUsed).toEqual([usage(draw), usage(mark), usage(entry)]);
  expect(g.s.players.A.active!.damageCounters).toBe(1);
  expect(g.s.players.A.deck.length).toBe(deck - 3);
  expect(g.s.next.type).toBe("action");
  expect(g.s.events.some((event) => "offered" in event)).toBe(false);
  g.audit();
});

function invalid(g: ReturnType<typeof duel>, mutate: (s: MatchState) => void) {
  const bad = structuredClone(g.s);
  mutate(bad);
  expect(checkInvariants(bad, g.scripts).some((e) => e.code === "I06")).toBe(true);
  expect(restoreMatch(bad, g.config, g.scripts).status).toBe("invalid");
}
const nested: CardScript = {
  id: "test.nested",
  didMoveToActive: () => ({
    kind: "effects",
    nodes: [
      {
        kind: "sequence",
        nodes: [
          {
            kind: "conditional",
            condition: "has_hand",
            then: [
              {
                kind: "optional",
                nodes: [
                  { kind: "allocate_damage_counters", zone: "board", total: 1, perTarget: 1 },
                ],
              },
            ],
          },
        ],
      },
    ],
  }),
};
test.each([0, 1])(
  "a nested entry gate keeps an auditable cursor before and after option %i",
  (option) => {
    const g = enter(nested);
    const usage = g.s.players.A.active!.id + "/" + nested.id;
    expect(g.s.players.A.entityAbilityUsed).toEqual([]);
    invalid(g, (s) => s.players.A.entityAbilityUsed.push(usage));
    invalid(g, (s) => {
      delete s.triggers[0]!.offered;
    });
    invalid(g, (s) => s.triggers[0]!.offered!.push(usage));
    invalid(g, (s) => s.triggers[0]!.offered!.unshift("foreign/entry"));
    g.audit();
    g.decide("A", { kind: "choose_option", option });
    if (option) {
      expect(g.s.players.A.entityAbilityUsed).toEqual([usage]);
      invalid(g, (s) => s.players.A.entityAbilityUsed.pop());
      g.audit();
      g.decide("A", { kind: "allocate_counters", allocations: [1] });
    }
    expect(g.s.players.A.entityAbilityUsed).toEqual(option ? [usage] : []);
    expect(g.s.players.B.active!.damageCounters).toBe(option);
    expect(g.s.next.type).toBe("action");
    g.audit();
  },
);
