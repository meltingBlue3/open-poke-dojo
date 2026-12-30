import {
  Energy,
  type CardDefinition,
  type CardScript,
  type EffectNode,
} from "@open-poke-dojo/engine";
import { expect, test } from "vitest";
import { basic, duel, identity, slot } from "./duel.js";
import { source } from "./m71-fixture.js";

const forest = source("GC-001538"),
  pech = source("GC-000476");
const pass = { kind: "pass" } as const;
const hit = { kind: "attack", attack: "E0692" } as const;
const retreat = { kind: "retreat" as const, bench: 0, discard: [] };
const twoEnergy: CardDefinition = {
  ...identity("two Energy"),
  category: "energy",
  basic: false,
  energyProfile: { units: [[Energy.Darkness], [Energy.Colorless]] },
};
const protectingEnergy: CardDefinition = {
  ...identity("ability protection"),
  category: "energy",
  basic: false,
  energyProfile: { units: [[Energy.Psychic]], protectAbilities: true },
};
const blank: CardDefinition = {
  ...identity("replacement field"),
  category: "trainer",
  subtype: "stadium",
  requires: "none",
  effect: [],
};
const poison = (counters = 1, side: "self" | "opponent" = "opponent"): EffectNode => ({
  kind: "condition",
  side,
  spec: { kind: "poison", counters },
});
const silence: CardScript = {
  id: "probe.silence",
  benchSuppression: true,
  onQuerySuppression: ({ slot }) => slot.id === "F0173",
};

test.each([
  ["ordinary", Energy.Fire, 9],
  ["dark excludes only Stadium", Energy.Darkness, 7],
] as const)("real attack adds poison and retreat lock (%s)", (_, attribute, expected) => {
  const g = duel({
    A: [pech, twoEnergy, forest],
    B: [basic("target", { hp: 300, retreat: 0, attribute }), basic("reserve")],
    bench: { B: [1] },
  });
  g.act({ kind: "attach", card: g.hand(0), target: 0 });
  g.act({ kind: "stadium", card: g.hand(0) });
  g.act(hit);
  expect(g.s.players.B.active!.damageCounters).toBe(expected);
  expect(g.s.players.B.active!.conditions.poison?.counters).toBe(1);
  expect(g.actions()).not.toContainEqual(retreat);
  expect(g.rejected(retreat)).toBe("rejected");
  g.audit();
  g.act(pass);
  g.act(pass);
  expect(g.actions()).toContainEqual(retreat);
  g.audit();
});

test.each([true, false])(
  "stadium is symmetric and retains a strong poison instance (owner A=%s)",
  (firstOwns) => {
    const user = basic("poison both", {
      hp: 300,
      attribute: Energy.Fire,
      attacks: [
        {
          id: "poison",
          name: "poison",
          cost: [],
          damage: 0,
          a5Effect: [poison(6), poison(6, "self")],
        },
      ],
    });
    const g = duel({ A: [user, forest], B: [user, forest] });
    if (!firstOwns) g.act(pass);
    g.act({ kind: "stadium", card: g.hand(0) });
    if (!firstOwns) g.act(pass);
    g.act({ kind: "attack", attack: "poison" });
    for (const seat of ["A", "B"] as const) {
      expect(g.s.players[seat].active!.conditions.poison?.counters).toBe(6);
      expect(g.s.players[seat].active!.damageCounters).toBe(8);
    }
    g.audit();
  },
);

test.each([true, false])(
  "ability protection has no effect on C1 accumulation (%s)",
  (protectedHost) => {
    const g = duel({
      A: [pech, twoEnergy, forest],
      B: [
        basic("strong", {
          hp: 300,
          attribute: Energy.Fire,
          attacks: [
            {
              id: "self",
              name: "self",
              cost: [],
              damage: 0,
              a5Effect: [poison(6, "self")],
            },
          ],
        }),
        protectingEnergy,
      ],
    });
    g.act({ kind: "stadium", card: g.hand(1) });
    g.act(pass);
    if (protectedHost) g.act({ kind: "attach", card: g.hand(0), target: 0 });
    const offset = g.s.events.length;
    g.act({ kind: "attack", attack: "self" });
    expect(g.s.players.B.active!.damageCounters).toBe(13);
    expect(g.s.players.B.active!.conditions.poison?.counters).toBe(6);
    expect(
      g.s.events.slice(offset).flatMap((e) => (e.type === "damageCountersPlaced" ? [e.count] : [])),
    ).toEqual([13]);
    g.audit();
  },
);

test("Pecharunt suppresses when a silencer appears, then Stadium replacement leaves original poison", () => {
  const g = duel({
    A: [pech, twoEnergy, forest, blank],
    B: [basic("target", { hp: 300 }), basic("silencer", { abilities: [slot(silence.id)] })],
    scripts: [silence],
  });
  g.act({ kind: "attach", card: g.hand(0), target: 0 });
  g.act({ kind: "stadium", card: g.hand(0) });
  g.act(hit);
  expect(g.s.players.B.active!.damageCounters).toBe(9);
  const original = g.s.players.B.active!.conditions.poison;
  g.act({ kind: "play", card: g.hand(0) });
  g.act(pass);
  expect(g.s.players.B.active!.damageCounters).toBe(12);
  g.act({ kind: "stadium", card: g.hand(0) });
  g.act(pass);
  expect(g.s.players.B.active!.damageCounters).toBe(13);
  expect(g.s.players.B.active!.conditions.poison).toEqual(original);
  g.audit();
});

test("a Benched Pecharunt cannot boost poison; moving it active makes the boost live", () => {
  const mon = basic("poison attacker", {
    hp: 300,
    retreat: 0,
    attacks: [
      {
        id: "poison",
        name: "poison",
        cost: [],
        damage: 0,
        a5Effect: [poison()],
      },
    ],
  });
  const g = duel({
    A: [mon, pech, forest],
    B: [basic("target", { hp: 300 })],
    bench: { A: [1] },
  });
  g.act({ kind: "stadium", card: g.hand(0) });
  g.act({ kind: "attack", attack: "poison" });
  expect(g.s.players.B.active!.damageCounters).toBe(3);
  g.act(pass);
  g.act({ kind: "retreat", bench: 0, discard: [] });
  g.act(pass);
  expect(g.s.players.B.active!.damageCounters).toBe(14);
  g.audit();
});

test("real jungle and Pecharunt poison knockout waits for C5, then prizes and promotion", () => {
  const g = duel({
    A: [pech, twoEnergy, forest],
    B: [basic("fragile", { hp: 90 }), basic("reserve")],
    bench: { B: [1] },
  });
  g.act({ kind: "attach", card: g.hand(0), target: 0 });
  g.act({ kind: "stadium", card: g.hand(0) });
  g.act(hit);
  expect(g.s.checkpointOrigin).toBe("checkup");
  expect(g.prompt("A").kind).toBe("prize");
  expect(g.s.events.findLastIndex((e) => e.type === "checkup" && e.step === 5)).toBeLessThan(
    g.s.events.findIndex((e) => e.type === "knockout"),
  );
  g.audit();
  g.decide("A", { kind: "prize", slots: [0] });
  g.audit();
  g.decide("B", { kind: "promote", bench: 0 });
  expect(g.s.current).toBe("B");
  g.audit();
});
