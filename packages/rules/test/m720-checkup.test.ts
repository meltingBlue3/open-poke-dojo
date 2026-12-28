import {
  Energy,
  pokemon,
  type CardDefinition,
  type CardScript,
  type EffectNode,
} from "@open-poke-dojo/engine";
import { expect, test } from "vitest";
import { basic, duel, identity, slot } from "./duel.js";

const forest: CardScript = {
  id: "test.forest",
  onCheckupStep({ step, target, s }) {
    if (step === "poison" && pokemon(s, target).attribute !== Energy.Darkness)
      return { poisonCountersDelta: 2 };
  },
};
const boost: CardScript = {
  id: "test.boost",
  onCheckupStep({ step, targetSeat, seat }) {
    if (seat !== targetSeat && step === "poison") return { poisonCountersDelta: 5 };
  },
};
const field: CardDefinition = {
  ...identity("forest"),
  category: "trainer",
  subtype: "stadium",
  requires: "none",
  effect: [],
  script: forest.id,
};
const poison = (counters = 1): EffectNode => ({
  kind: "condition",
  side: "opponent",
  spec: { kind: "poison", counters },
});
const user = (a5Effect: EffectNode[], scripts: CardScript[] = []) =>
  basic("user", {
    hp: 300,
    abilities: scripts.map(({ id }) => slot(id)),
    attacks: [{ id: "hit", name: "Hit", cost: [], damage: 0, a5Effect }],
  });
const hit = { kind: "attack", attack: "hit" } as const;
const target = basic("target", { hp: 300 });
test.each([
  ["ordinary", 1, Energy.Fire, 3],
  ["strong", 6, Energy.Fire, 8],
  ["excluded", 1, Energy.Darkness, 1],
  ["absent", null, Energy.Water, 0],
] as const)("step 1 adds to the original poison instance (%s)", (_, base, attribute, total) => {
  const g = duel({
    A: [user(base ? [poison(base)] : []), field],
    B: [{ ...target, attribute }],
    scripts: [forest],
  });
  g.act({ kind: "stadium", card: g.hand(0) });
  g.act(hit);
  const victim = g.s.players.B.active!;
  expect(victim.conditions.poison?.counters ?? null).toBe(base);
  expect(victim.damageCounters).toBe(total);
  expect(g.s.events.filter((e) => e.type === "damage")).toHaveLength(0);
  expect(g.s.events.flatMap((e) => (e.type === "damageCountersPlaced" ? [e.count] : []))).toEqual(
    total ? [total] : [],
  );
  g.audit();
});

test("a live ability and stadium stack until suppression and replacement, without changing the poison", () => {
  const silence: CardScript = {
    id: "test.silence",
    benchSuppression: true,
    onQuerySuppression: ({ slot }) => slot.id === boost.id,
  };
  const blank: CardDefinition = {
    ...identity("clear"),
    category: "trainer",
    subtype: "stadium",
    requires: "none",
    effect: [],
  };
  const g = duel({
    A: [user([poison()], [boost]), field, blank],
    B: [target, basic("silencer", { abilities: [slot(silence.id)] })],
    scripts: [boost, forest, silence],
  });
  g.act({ kind: "stadium", card: g.hand(0) });
  g.act(hit);
  const instance = g.s.players.B.active!.conditions.poison;
  expect(g.s.players.B.active!.damageCounters).toBe(8);
  g.audit();
  g.act({ kind: "play", card: g.hand(0) });
  g.act({ kind: "pass" });
  expect(g.s.players.B.active!.damageCounters).toBe(11);
  g.act({ kind: "stadium", card: g.hand(0) });
  g.act({ kind: "pass" });
  expect(g.s.players.B.active!.damageCounters).toBe(12);
  expect(g.s.players.B.active!.conditions.poison).toEqual(instance);
  expect(g.s.events.flatMap((e) => (e.type === "damageCountersPlaced" ? [e.count] : []))).toEqual([
    8, 3, 1,
  ]);
  g.audit();
});

const protection: CardDefinition = {
  ...identity("protection"),
  category: "energy",
  basic: false,
  energyProfile: { units: [[Energy.Psychic]], protectAbilities: true },
};
test.each([true, false])(
  "two boosts enter C1 before C2 and C5, ability protection=%s",
  (protectedHost) => {
    const late: CardScript = {
      id: "test.last",
      onCheckupStep: ({ seat, step, targetSeat, target }) =>
        seat !== targetSeat && step === "counters" && target.conditions.poison
          ? { counters: 4 }
          : undefined,
    };
    const burn: EffectNode = { kind: "condition", side: "opponent", spec: { kind: "burn" } };
    const g = duel({
      A: [user([poison(), burn], [boost, late]), basic("helper", { abilities: [slot(boost.id)] })],
      B: [target, protection],
      bench: { A: [1] },
      scripts: [boost, late],
      tape: [true],
      granular: true,
    });
    if (protectedHost) {
      g.act({ kind: "pass" });
      g.act({ kind: "attach", card: g.hand(0), target: 0 });
      g.act({ kind: "pass" });
    }
    const offset = g.s.events.length;
    g.act(hit);
    expect(g.s.progress.task).toMatchObject({ kind: "checkup", step: 2 });
    expect(g.s.players.B.active!.damageCounters).toBe(13);
    g.audit();
    g.settle();
    const trace = g.s.events
      .slice(offset)
      .flatMap((e) =>
        e.type === "checkup"
          ? ["C" + e.step]
          : e.type === "damageCountersPlaced"
            ? [String(e.count)]
            : [],
      );
    expect(trace).toEqual([
      "11",
      "C1",
      "2",
      "C2",
      "C3",
      "C4",
      ...(protectedHost ? [] : ["4"]),
      "C5",
    ]);
    expect(g.s.players.B.active!.damageCounters).toBe(protectedHost ? 13 : 17);
    g.audit();
  },
);

test("poison knockout waits for the entire checkup, then prizes and promotion precede T0", () => {
  const g = duel({
    A: [user([poison()]), field],
    B: [basic("fragile", { hp: 30 }), target],
    bench: { B: [1] },
    scripts: [forest],
  });
  g.act({ kind: "stadium", card: g.hand(0) });
  g.act(hit);
  expect(g.s.checkpointOrigin).toBe("checkup");
  expect(g.prompt("A").kind).toBe("prize");
  expect(g.s.events.findLastIndex((e) => e.type === "checkup" && e.step === 5)).toBeLessThan(
    g.s.events.findIndex((e) => e.type === "knockout"),
  );
  expect(g.s.turnKnockouts).toEqual([]);
  g.audit();
  g.decide("A", { kind: "prize", slots: [0] });
  g.audit();
  g.decide("B", { kind: "promote", bench: 0 });
  expect(g.s.current).toBe("B");
  expect(g.s.previousTurn?.knockouts).toEqual([]);
  g.audit();
});

test.each([NaN, Infinity, 0.5, Number.MAX_SAFE_INTEGER + 1, Number.MAX_SAFE_INTEGER])(
  "an invalid or overflowing poison increment (%s) cannot commit",
  (delta) => {
    const invalid: CardScript = {
      id: "test.invalid",
      onCheckupStep: ({ step }) => (step === "poison" ? { poisonCountersDelta: delta } : undefined),
    };
    const g = duel({ A: [user([poison()], [invalid])], B: [target], scripts: [invalid] });
    expect(g.rejected(hit)).toBe("unresolved_ruling");
    expect(g.s.players.B.active!.conditions.poison).toBeNull();
    g.audit();
  },
);
test.each([-6, -10])("negative increments (%i) clamp only the final sum at zero", (delta) => {
  const minus: CardScript = {
    id: "test.minus",
    priority: -1,
    onCheckupStep: ({ step }) => (step === "poison" ? { poisonCountersDelta: delta } : undefined),
  };
  const g = duel({ A: [user([poison()], [minus, boost])], B: [target], scripts: [minus, boost] });
  g.act(hit);
  expect(g.s.players.B.active!.damageCounters).toBe(0);
  g.audit();
});
