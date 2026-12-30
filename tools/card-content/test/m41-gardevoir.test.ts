import { rulesPosition } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import {
  attackBaseDamage,
  queryAttackDamageModifiers,
  queryEffectiveAbilities,
  top,
  pokemon,
  type AbilitySlotId,
} from "@open-poke-dojo/engine";
import { active, attach, attack, cycle, evolve, pass } from "./batch-fixture.js";
import { dreepy, gardevoir, psychic, start, verify } from "./m41-fixture.js";

test.each([
  ["cn:10415", null, -20], // V
  ["cn:10687", "cn:10688", -20], // VSTAR
  ["cn:6853", "cn:6854", -20], // VMAX
  [dreepy, null, 0], // ordinary basic
  [dreepy, "cn:17606", 0], // evolved ex / Tera
] as const)("M4.1 damage-in aura against print %s, evolution %s", (basic, evolution, delta) => {
  let s = start(
    { opening: [dreepy, gardevoir], bench: [1] },
    { opening: [basic, ...(evolution ? [evolution, "cn:12383"] : [])] },
  );
  if (evolution)
    s = evolve(pass(cycle(s)), evolution, 0, evolution === "cn:17606" ? "cn:12383" : undefined);
  expect(
    queryAttackDamageModifiers(rulesPosition(s), active(s, "B"), active(s, "A")).defender,
  ).toBe(delta);
  expect(
    queryAttackDamageModifiers(rulesPosition(s), active(s, "B"), s.players.A.bench[0]!).defender,
  ).toBe(delta);
  verify(s);
});

test("M4.1 duplicate effective aura slots do not stack and Ability suppression disables the aura", () => {
  const state = start({ opening: [dreepy, gardevoir], bench: [1] }, { opening: ["cn:10415"] });
  // Deck construction forbids duplicate Radiant cards. Only the pure static query is
  // exercised on a deliberately unreachable duplicate-host snapshot.
  const s = structuredClone(state);
  const source = s.players.A.bench[0]!;
  s.players.A.bench.push(structuredClone(source));
  const query = () =>
    queryAttackDamageModifiers(rulesPosition(s), active(s, "B"), active(s, "A")).defender;
  expect(query()).toBe(-20);
  const rival = pokemon(s, active(s, "B"));
  rival.abilities.push({
    id: "test-suppression" as AbilitySlotId,
    name: "封锁探针",
    script: "gas",
  });
  expect(queryEffectiveAbilities(rulesPosition(s), source)).toEqual([]);
  expect(query()).toBe(0);
  expect(top(source)).toBe(top(state.players.A.bench[0]!));
});

test.each([0, 1, 3])("M4.1 Psychic does 70+20×%i opposing Active energy units", (units) => {
  let s = start(
    { opening: [gardevoir, psychic, psychic, psychic] },
    { opening: ["cn:10415", psychic, psychic, psychic] },
  );
  for (let i = 0; i < 3; i++) {
    s = attach(s, psychic);
    if (i < 2) {
      s = pass(s);
      if (i < units) s = attach(s, psychic);
      s = pass(s);
    }
  }
  if (units === 3) s = pass(attach(pass(s), psychic));
  const move = pokemon(s, active(s)).attacks[0]!;
  expect(attackBaseDamage(s, active(s), move, move)).toBe(70 + 20 * units);
  s = attack(s, "E4117");
  expect(s.events.findLast((e) => e.type === "damage")?.trace).toMatchObject({
    D1: 70 + 20 * units,
    D6: 70 + 20 * units,
  });
  verify(s);
});

test("M4.1 an actual V attack receives the -20 aura on another allied Pokémon", () => {
  let s = start(
    { opening: [dreepy, gardevoir], bench: [1] },
    { opening: ["cn:10415", psychic, psychic, psychic] },
  );
  for (let i = 0; i < 3; i++) {
    s = attach(pass(s), psychic);
    if (i < 2) s = pass(s);
  }
  s = attack(s, "E3065");
  expect(s.events.findLast((e) => e.type === "damage")?.trace).toMatchObject({ D1: 80, D6: 60 });
  verify(s);
});

test.each([
  ["cn:10687", "cn:10688", "E1401", 4, 220, 200],
  ["cn:6853", "cn:6854", "E0469", 3, 100, 80],
] as const)(
  "M4.1 actual VSTAR/VMAX attack %s→%s applies aura at D5",
  (base, evolution, slot, cost, d1, d6) => {
    let s = start(
      { opening: ["cn:10415", gardevoir], bench: [1] },
      { opening: [base, evolution, ...Array<string>(cost).fill(psychic)] },
    );
    for (let i = 0; i < cost; i++) {
      s = attach(pass(s), psychic);
      if (i === 1) s = evolve(s, evolution);
      if (i + 1 < cost) s = pass(s);
    }
    s = attack(s, slot);
    expect(s.events.findLast((e) => e.type === "damage")?.trace).toMatchObject({ D1: d1, D6: d6 });
    verify(s);
  },
);
