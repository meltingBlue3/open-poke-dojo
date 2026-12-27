import { expect, test } from "vitest";
import { Energy, type StaticModifierSpec } from "@open-poke-dojo/engine";
import { basic } from "./duel.js";
import { check, dummy, hit, host, pass, play, testGame } from "./m71-fixture.js";
import { item } from "./m710-fixture.js";

// Synthetic controls without live A1/entry hooks. See m714-combat and m714-entry for real prints.
const twinBlade = basic("piercing multi-target probe", {
  attacks: [
    {
      id: "pierce",
      name: "pierce",
      cost: [],
      damage: 50,
      targets: { zone: "any_opponent", count: 2 },
      ignore: { weakness: true, resistance: true, defenderEffects: true },
    },
  ],
});
const tera = basic("tera target", { ruleTags: ["tera"], hp: 230 });
const ward = basic("ward target", { protections: { preventAttackDamage: true } });

test("16277: piercing bypasses defender effects for both active and selected bench targets", () => {
  const g = testGame([twinBlade], [hit("pierce"), host(0), host(0)], {
    B: [ward, tera],
    bench: { B: [1] },
  });
  // Official FAQ expects 50 damage both times, including a Tera on the Bench.
  expect(g.s.players.B.active!.damageCounters).toBe(5);
  expect(g.s.players.B.bench[0]!.damageCounters).toBe(5);
});

const cobalt: StaticModifierSpec = {
  kind: "damage_out",
  amount: 20,
  scope: "own_board",
  opponentActiveOnly: true,
  attacker: {
    kind: "all",
    predicates: [
      { kind: "hasTrait", value: "future" },
      { kind: "not", predicate: { kind: "name", value: "cobalt probe" } },
    ],
  },
};
const crown = basic("cobalt probe", {
  ruleTags: ["future", "ex"],
  abilities: [{ id: "cobalt" as never, name: "cobalt", staticModifiers: [cobalt] }],
});
const future = basic("future probe", { ruleTags: ["future"] });
test.each([future, crown])(
  "16277: two static Cobalt modifiers stack only for other Future Pokemon (%s)",
  (user) => {
    const g = testGame([user, crown, crown], [hit("hit")], { bench: { A: [1, 2] } });
    expect(g.s.players.B.active!.damageCounters).toBe(user === crown ? 1 : 5);
  },
);

test("18745: default A1 legality does not distinguish the second player's first turn", () => {
  const g = testGame([dummy], [pass], { B: [basic("second-turn attack probe")] });
  expect(g.s.current).toBe("B");
  expect(g.s.players.B.personalTurns).toBe(1);
  expect(g.actions()).toContainEqual({ kind: "attack", attack: "hit" });
});

test("18745 negative control: legacy host filters still refer to the defending host", () => {
  const shield = basic("conditional protection probe", {
    attacks: [
      {
        id: "shield",
        name: "shield",
        cost: [],
        damage: 10,
        a5Effect: [
          {
            kind: "modifier",
            side: "self",
            modifier: {
              kind: "prevent_attack_damage",
              value: 1,
              scope: "entity",
              duration: "until_end_of_opponent_next_turn",
              filter: { basic: true, pokemonType: Energy.Psychic },
            },
          },
        ],
      },
    ],
  });
  const colorless = basic("colorless attacker", { attribute: Energy.Colorless });
  const g = testGame([shield], [hit("shield"), hit("hit")], { B: [colorless] });
  // The filter is tested against the protected Psychic host, not against the attacker.
  expect(g.s.players.A.active!.damageCounters).toBe(0);
});

test("20036: an attack's A1 declaration is offered independent of the Rocket board count", () => {
  const rocket = basic("火箭队的A");
  testGame(
    [basic("火箭队的A1"), rocket],
    [
      check((s, g) => {
        expect(s.players.A.bench).toHaveLength(1);
        expect(g.actions()).toContainEqual({ kind: "attack", attack: "hit" });
      }),
    ],
    { bench: { A: [1] } },
  );
});

test("15653: switch records arrival but supplies no triggered continuation for bench arrival", () => {
  const swap = item("arrival probe", { kind: "switch_active", side: "self", target: "active" });
  const benched = basic("arrival target");
  const g = testGame([dummy, benched, swap], [play(swap), host(0)], { bench: { A: [1] } });
  expect(g.s.players.A.active!.movedToActiveTurn).toBe(g.s.turn);
  expect(g.s.stack).toEqual([]);
  expect(g.s.players.B.active!.damageCounters).toBe(0);
});
