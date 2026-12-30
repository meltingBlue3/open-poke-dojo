import { expect, test } from "vitest";
import { readMatch } from "@open-poke-dojo/engine";
import { basic, observers, slot } from "./duel.js";
import { G, attach, check, dummy, hit, pass, prompt, source, testGame } from "./m71-fixture.js";

test("inspection is a read-only confirmation for the attacking player", () => {
  const scout = basic("scout", {
    attacks: [
      {
        id: "look",
        name: "look",
        cost: [],
        damage: 0,
        a5Effect: [{ kind: "behavior", id: "std.inspect-opposing-hand" }],
      },
    ],
  });
  const before: string[] = [];
  const g = testGame(
    [scout],
    [
      check((s) => before.push(...s.players.B.hand)),
      hit("look"),
      prompt((p, g) => {
        expect(p.candidates?.map((c) => c.print)).toEqual(
          before.map((id) => g.s.instances[id]!.printId),
        );
        expect(p).toMatchObject({ targetSeat: "B", options: [], max: 0, min: 0 });
        for (const o of observers.slice(1))
          expect(readMatch(g.s, o, g.scripts)).toMatchObject({ viewing: null, prompt: null });
        return { kind: "select_cards", cards: [] };
      }),
    ],
    { B: [dummy, G] },
  );
  expect(g.s.players.B.hand.slice(0, before.length)).toEqual(before);
  for (const o of observers.slice(1)) {
    const v = readMatch(g.s, o, g.scripts);
    if (!("events" in v)) throw Error("missing events");
    expect(v.events.some((e) => e.type === "cardsInspected")).toBe(false);
  }
});
test.each([false, true])(
  "only an active opposing root increases basic attack costs, active=%s",
  (active) => {
    const root = basic("root", { abilities: [slot("std.primordial-root")] });
    const g = testGame(
      [dummy, G],
      [
        check((_, g) => expect(g.actions().some((a) => a.kind === "attack")).toBe(!active)),
        attach(G),
        hit("hit"),
      ],
      { B: active ? [root, dummy] : [dummy, root], bench: { B: [1] } },
    );
    expect(g.s.players.B.active!.damageCounters).toBe(1);
  },
);
test("cover rejects a hostile attack effect, damage still lands", () => {
  const foe = basic("confuser", {
    attacks: [
      {
        id: "hit",
        name: "hit",
        cost: [],
        damage: 10,
        a5Effect: [{ kind: "condition", side: "opponent", spec: { kind: "confusion" } }],
      },
    ],
  });
  const defender = basic("cover", { abilities: [slot("std.cover-protection")] });
  const g = testGame([foe], [hit("hit")], { B: [defender] });
  expect(g.s.players.B.active!.conditions.exclusive).toBeNull();
  expect(g.s.players.B.active!.damageCounters).toBe(1);
});
test.each([false, true])(
  "named energy gives one bonus regardless of units, matching=%s",
  (matching) => {
    const mon = basic("火箭队的甲", {
      attacks: [
        { id: "hit", name: "hit", cost: [], damage: 60, script: "std.rocket-energy-bonus" },
      ],
    });
    const e = matching ? source("GC-001707") : G;
    const g = testGame([mon, e, e], [attach(e), pass, pass, attach(e), hit("hit")]);
    expect(g.s.players.B.active!.damageCounters).toBe(matching ? 12 : 6);
  },
);

test.each([true, false])(
  "a targeted switch checks only the named recipient, active protected=%s",
  (activeProtected) => {
    const guard = basic("immune", { protections: { preventAttackEffects: true } });
    const B = activeProtected ? [guard, dummy] : [dummy, guard];
    for (const called of [true, false]) {
      const attacker = basic("caller", {
        attacks: [
          {
            id: "call",
            name: "call",
            cost: [],
            damage: 0,
            a5Effect: [
              called
                ? { kind: "switch_active", side: "opponent", target: "bench" }
                : {
                    kind: "switch_active",
                    side: "opponent",
                    target: "active",
                    chooser: "opponent",
                  },
            ],
          },
        ],
      });
      const g = testGame(
        [attacker],
        [
          hit("call"),
          prompt(
            (p) => ({ kind: "select_target", target: String(p.options[0]) }),
            called ? "A" : "B",
          ),
        ],
        { B, bench: { B: [1] } },
      );
      const succeeds = activeProtected === called;
      expect(g.s.players.B.active!.layers[0]!.card).toBe(succeeds ? "B:1" : "B:0");
      expect(g.s.events.some((e) => e.type === "effectBlocked")).toBe(!succeeds);
    }
  },
);
