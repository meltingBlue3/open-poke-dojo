import { expect, test } from "vitest";
import {
  Energy,
  top,
  type AttackSlotDefinition,
  type CardDefinition,
} from "@open-poke-dojo/engine";
import type { ScenarioStep } from "./table-scenarios.js";
import { basic, identity } from "./duel.js";
import {
  attach,
  check,
  dummy,
  G,
  L,
  hit,
  host,
  pass,
  pick,
  cardIndex,
  prompt,
  special,
  testGame,
} from "./m71-fixture.js";

const attacker = (fields: Partial<AttackSlotDefinition>) =>
  basic("m712 board user", {
    hp: 600,
    attacks: [{ id: "hit", name: "hit", cost: [], damage: 20, ...fields }],
  });
const weak = basic("weak", {
  hp: 600,
  weakness: { attribute: Energy.Psychic, factor: 2 },
  resistance: null,
  retreat: 0,
});
const tera = basic("tera", {
  hp: 600,
  ruleTags: ["tera", "ex"],
  weakness: { attribute: Energy.Psychic, factor: 2 },
});
const stadium: CardDefinition = {
  ...identity("stadium"),
  category: "trainer",
  subtype: "stadium",
  requires: "none",
  effect: [],
};
const playStadium: ScenarioStep = {
  handAct: (hand, g) => ({ kind: "stadium", card: hand(cardIndex(g, stadium)) }),
};
const remove = { kind: "remove_field_card", targets: ["stadium"], destination: "discard" } as const;
const heal = (amount: number, benchOnly = false) =>
  ({ kind: "behavior", id: "std.heal-selected-pokemon", params: { amount, benchOnly } }) as const;
const discard = (amount: number) =>
  ({
    kind: "behavior",
    id: "std.discard-source-typed-energy",
    params: { amount, attribute: Energy.Grass },
  }) as const;
const leader = basic("approaching attacker", {
  hp: 600,
  attacks: [
    { id: "hit", name: "hit", cost: [], damage: 50, targets: { all: true, benchDamage: 50 } },
  ],
});

test.each([false, true])("stadium discard completes with and without a stadium %s", (present) => {
  const g = testGame(
    [attacker({ a5Effect: [{ ...remove, targets: ["stadium"] }] }), stadium],
    [...(present ? [playStadium] : []), hit("hit")],
  );
  expect(g.s.stadium).toBeNull();
  expect(g.s.players.A.discard.length).toBe(Number(present));
  expect(g.s.players.B.active!.damageCounters).toBe(2);
});
test("mandatory and optional stadium discard differ", () => {
  const field = { ...remove, targets: ["stadium" as const] };
  const a = attacker({ a5Effect: [{ kind: "optional", nodes: [field] }] });
  const g = testGame(
    [a, stadium],
    [playStadium, hit("hit"), { decide: ["A", { kind: "choose_option", option: 0 }] }],
  );
  expect(g.s.stadium).not.toBeNull();
});
test("the self-switch can be declined or accepted, and no bench means no prompt", () => {
  const a = attacker({
    a5Effect: [
      {
        kind: "conditional",
        condition: "has_bench",
        then: [
          { kind: "optional", nodes: [{ kind: "switch_active", side: "self", target: "active" }] },
        ],
      },
    ],
  });
  for (const yes of [0, 1]) {
    const g = testGame(
      [a, dummy],
      [
        hit("hit"),
        { decide: ["A", { kind: "choose_option", option: yes }] },
        ...(yes ? [host()] : []),
      ],
      { bench: { A: [1] } },
    );
    expect(top(g.s.players.A.active!)).toBe(yes ? "A:1" : "A:0");
  }
  expect(top(testGame([a], [hit("hit")]).s.players.A.active!)).toBe("A:0");
});
test("retreat lock expires after the opposing turn", () => {
  const a = attacker({
    a5Effect: [
      {
        kind: "modifier",
        side: "opponent",
        modifier: {
          kind: "cannot_retreat",
          scope: "entity",
          duration: "until_end_of_opponent_next_turn",
          value: 1,
        },
      },
    ],
  });
  testGame(
    [a],
    [
      hit("hit"),
      check((_, g) => expect(g.actions().some((a) => a.kind === "retreat")).toBe(false)),
      pass,
      pass,
      check((_, g) => expect(g.actions().some((a) => a.kind === "retreat")).toBe(true)),
    ],
    { B: [weak, dummy], bench: { B: [1] } },
  );
});
test("special-only discard never selects basic Energy and is a no-op without specials", () => {
  const a = attacker({
    a5Effect: [
      { kind: "discard_attached_energy", target: "opponent_active", count: 1, specialOnly: true },
    ],
  });
  for (const withSpecial of [false, true]) {
    const g = testGame(
      [a],
      [
        pass,
        attach(G),
        pass,
        ...(withSpecial ? [pass, attach(special), pass] : []),
        hit("hit"),
        ...(withSpecial
          ? [check((_, g) => expect(g.prompt("A").options).toHaveLength(1)), pick()]
          : []),
      ],
      { B: [dummy, G, special] },
    );
    expect(g.s.players.B.active!.attachments.map((a) => a.role)).toEqual(["basic_energy"]);
    expect(g.s.players.B.discard.length).toBe(Number(withSpecial));
  }
});
test("typed discard uses actual effective units, no redundant payment or impossible next prompt", () => {
  const a = attacker({ a5Effect: [discard(2)] });
  const g = testGame(
    [a, G, L, special],
    [
      attach(G),
      pass,
      pass,
      attach(L),
      pass,
      pass,
      attach(special),
      hit("hit"),
      check((_, g) => expect(g.prompt("A").options).toHaveLength(1)),
      pick(),
    ],
  );
  expect(g.s.players.A.discard).toEqual(["A:3"]);
  expect(g.s.players.A.active!.attachments.map((a) => a.card)).toEqual(["A:1", "A:2"]);
  const two = testGame(
    [a, G, G, L],
    [attach(G), pass, pass, attach(G), pass, pass, attach(L), hit("hit"), pick(), pick()],
  );
  expect(two.s.players.A.discard).toHaveLength(2);
  expect(two.s.players.A.active!.attachments.map((a) => a.card)).toEqual(["A:3"]);
  const lacking = testGame([a, L], [attach(L), hit("hit")]);
  expect(lacking.s.players.A.discard).toEqual([]);
});
test("discard-all removes Energy, not a Tool", () => {
  const tool: CardDefinition = {
    ...identity("tool"),
    category: "trainer",
    subtype: "pokemon_tool",
    requires: "none",
    effect: [],
  };
  const a = attacker({
    a5Effect: [{ kind: "discard_attached_energy", target: "active", count: "all" }],
  });
  const g = testGame(
    [a, G, special, tool],
    [
      { handAct: (hand) => ({ kind: "tool", card: hand(2), target: 0 }) },
      attach(G),
      pass,
      pass,
      attach(special),
      hit("hit"),
    ],
  );
  expect(g.s.players.A.discard.length).toBe(2);
  expect(g.s.players.A.active!.attachments.map((a) => a.role)).toEqual(["pokemon_tool"]);
});
test.each([false, true])("selected heal caps at existing damage; benchOnly=%s", (benchOnly) => {
  const a = attacker({ damage: 0, a5Effect: [heal(30, benchOnly)] });
  const g = testGame(
    [a, dummy],
    [
      pass,
      hit("hit"),
      check((_, g) => expect(g.s.players.A.active!.damageCounters).toBe(5)),
      hit("hit"),
      check((_, g) => expect(g.prompt("A").options).toHaveLength(benchOnly ? 1 : 2)),
      host(),
    ],
    { B: [leader], bench: { A: [1] } },
  );
  expect(g.s.players.A.active!.damageCounters).toBe(benchOnly ? 5 : 2);
  expect(g.s.players.A.bench[0]!.damageCounters).toBe(benchOnly ? 2 : 5);
  const noDamage = testGame([a, dummy], [hit("hit")], { bench: { A: [1] } });
  expect(noDamage.s.players.A.active!.damageCounters).toBe(0);
});
test("heal every own Pokémon and sleep followed by healing are independent of opponent damage", () => {
  const team = attacker({
    damage: 0,
    a5Effect: [{ kind: "heal", target: "own_board", amount: 30 }],
  });
  const g = testGame([team, dummy], [pass, hit("hit"), hit("hit")], {
    B: [leader],
    bench: { A: [1] },
  });
  expect(g.s.players.A.active!.damageCounters).toBe(2);
  expect(g.s.players.A.bench[0]!.damageCounters).toBe(2);
  const sleeping = attacker({
    damage: 0,
    a5Effect: [
      { kind: "condition", side: "self", spec: { kind: "sleep" } },
      { kind: "heal", target: "source", amount: 60 },
    ],
  });
  const s = testGame([sleeping], [pass, hit("hit"), hit("hit")], { B: [leader], tape: [false] });
  expect(s.s.players.A.active!.damageCounters).toBe(0);
  expect(s.s.players.A.active!.conditions.exclusive?.kind).toBe("sleep");
});
test("opposing spread and friendly recoil exclude Tera and bench weakness", () => {
  const a = attacker({ targets: { benchDamage: 30, all: true }, recoil: { bench: 20 } });
  const g = testGame([a, weak, tera], [hit("hit")], {
    B: [weak, weak, tera],
    bench: { A: [1, 2], B: [1, 2] },
  });
  expect(g.s.players.B.active!.damageCounters).toBe(4);
  expect(g.s.players.B.bench.map((e) => e.damageCounters)).toEqual([3, 0]);
  expect(g.s.players.A.bench.map((e) => e.damageCounters)).toEqual([2, 0]);
});
test("allocation is an attack effect not damage, so Tera can take counters but effect protection stops them", () => {
  const protectedMon = basic("protected", { hp: 600, protections: { preventAttackEffects: true } });
  const a = attacker({
    damage: 0,
    a5Effect: [{ kind: "allocate_damage_counters", zone: "bench", total: 5 }],
  });
  const g = testGame(
    [a],
    [hit("hit"), prompt(() => ({ kind: "allocate_counters", allocations: [2, 3] }))],
    { B: [dummy, tera, protectedMon], bench: { B: [1, 2] } },
  );
  expect(g.s.players.B.bench.map((e) => e.damageCounters)).toEqual([2, 0]);
  expect(g.s.players.B.active!.damageCounters).toBe(0);
});

test("active automatic counters, targeted counters and counter spread use effect protection and ignore Tera damage immunity", () => {
  const prot = basic("protected", { hp: 600, protections: { preventAttackEffects: true } });
  const auto = attacker({
    damage: 0,
    a5Effect: [
      { kind: "behavior", id: "std.place-opposing-active-counters", params: { count: 7 } },
    ],
  });
  expect(testGame([auto], [hit("hit")], { B: [tera] }).s.players.B.active!.damageCounters).toBe(7);
  expect(testGame([auto], [hit("hit")], { B: [prot] }).s.players.B.active!.damageCounters).toBe(0);
  const chosen = attacker({
    damage: 0,
    a5Effect: [
      { kind: "select_target", side: "opponent", zone: "board" },
      { kind: "place_counter", count: 3 },
    ],
  });
  for (const i of [0, 1]) {
    const g = testGame([chosen], [hit("hit"), host(i)], { B: [prot, tera], bench: { B: [1] } });
    expect(g.s.players.B.active!.damageCounters).toBe(0);
    expect(g.s.players.B.bench[0]!.damageCounters).toBe(i ? 3 : 0);
  }
  const all = attacker({
    damage: 0,
    a5Effect: [
      { kind: "sequence", forEach: "opponent", nodes: [{ kind: "place_counter", count: 2 }] },
    ],
  });
  const g = testGame([all], [hit("hit")], { B: [weak, tera, prot], bench: { B: [1, 2] } });
  expect(g.s.players.B.active!.damageCounters).toBe(2);
  expect(g.s.players.B.bench.map((e) => e.damageCounters)).toEqual([2, 0]);
});
test("poison and retreat lock apply together; effect protection applies to both", () => {
  const a = attacker({
    a5Effect: [
      { kind: "condition", side: "opponent", spec: { kind: "poison" } },
      {
        kind: "modifier",
        side: "opponent",
        modifier: {
          kind: "cannot_retreat",
          scope: "entity",
          duration: "until_end_of_opponent_next_turn",
          value: 1,
        },
      },
    ],
  });
  for (const protectedMon of [false, true]) {
    const b = basic("poison recipient", {
      hp: 600,
      retreat: 0,
      ...(protectedMon ? { protections: { preventAttackEffects: true } } : {}),
    });
    const g = testGame(
      [a],
      [
        hit("hit"),
        check((_, g) => expect(g.actions().some((a) => a.kind === "retreat")).toBe(protectedMon)),
      ],
      { B: [b, dummy], bench: { B: [1] } },
    );
    expect(!!g.s.players.B.active!.conditions.poison).toBe(!protectedMon);
  }
});
