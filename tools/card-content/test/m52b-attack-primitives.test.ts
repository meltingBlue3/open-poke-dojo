import { rulesPosition } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import {
  queryEffectiveMaxHP,
  type CardDefinition,
  type CardDefinitionId,
  type GameplayCardId,
  type MatchState,
} from "@open-poke-dojo/engine";
import {
  active,
  attack,
  attach,
  cycle,
  evolve,
  moves,
  pass,
  prints,
  resume,
  starter,
} from "./batch-fixture.js";
import { act, hand } from "./match.js";
import { format, profile, start } from "./m52a-fixture.js";

const psychic = "cn:14";
const chick = "cn:5220";
const corvisquire = "cn:5221";
const cramorant = "cn:5223";
const vmax = "cn:5224";
const applin = "cn:5190";
const dragapultV = "cn:5208";
const dragapultVmax = "cn:5209";
const armor = "cn:99001";
const health = "cn:99002";
const host = "cn:99003";
const protectedHost = "cn:99004";
const double = "cn:99005";
const waiver = "cn:99006";
const id = (name: string) => ({
  name,
  gameplayId: name as GameplayCardId,
  definitionId: name as CardDefinitionId,
});
function withFixtures() {
  const candidate = { ...profile, content: structuredClone(profile.content) };
  const basic = {
    category: "pokemon" as const,
    basic: true,
    hp: 100,
    attribute: 11 as const,
    weakness: null,
    resistance: null,
    retreat: 0,
    attacks: [],
    abilities: [],
    staticModifiers: [{ kind: "tool_limit" as const, scope: "self" as const, limit: 2 }],
  };
  const trainer = {
    category: "trainer" as const,
    subtype: "pokemon_tool" as const,
    requires: "none" as const,
    effect: [],
  };
  const defs: [string, CardDefinition][] = [
    [host, { ...id("Fixture host"), ...basic }],
    [
      protectedHost,
      { ...id("Fixture protected host"), ...basic, protections: { preventAttackEffects: true } },
    ],
    [
      armor,
      {
        ...id("Fixture armor"),
        ...trainer,
        staticModifiers: [{ kind: "damage_in", scope: "self", delta: -20 }],
      },
    ],
    [
      health,
      {
        ...id("Fixture health"),
        ...trainer,
        staticModifiers: [{ kind: "max_hp", scope: "self", delta: 30 }],
      },
    ],
    [
      double,
      {
        ...id("Fixture double energy"),
        category: "energy",
        basic: false,
        energyProfile: { units: [[11], [11]] },
      },
    ],
    [
      waiver,
      {
        ...id("Fixture waiver"),
        ...trainer,
        staticModifiers: [{ kind: "waive_attack_cost", scope: "self" }],
      },
    ],
  ];
  for (const [printId, def] of defs) {
    candidate.content.definitions[def.gameplayId] = def;
    candidate.content.prints[printId] = { printId, gameplayId: def.gameplayId, formats: [format] };
  }
  return starter(candidate, dragapultV, psychic);
}
const fixtureStart = withFixtures();
const tool = (s: MatchState, printId: string) =>
  act(s, { kind: "tool", card: hand(s, s.current, printId), target: 0 });

test.each([
  [0, false],
  [1, false],
  [2, false],
  [2, true],
] as const)(
  "GC-001255 strips %i enemy Tools before damage, protection=%s",
  (count, protectedField) => {
    let s = fixtureStart([chick, psychic], {
      B: [protectedField ? protectedHost : host, armor, health],
    });
    s = pass(attach(s, psychic));
    if (count > 0) s = tool(s, armor);
    if (count > 1) s = tool(s, health);
    s = pass(s);
    expect(queryEffectiveMaxHP(rulesPosition(s), active(s, "B"))).toBe(count === 2 ? 130 : 100);
    s = attack(s, "E0936");
    expect(active(s, "B").damageCounters).toBe(protectedField ? 0 : 1);
    expect(queryEffectiveMaxHP(rulesPosition(s), active(s, "B"))).toBe(protectedField ? 130 : 100);
    expect(prints(s, s.players.B.discard)).toEqual(
      protectedField ? [] : [armor, health].slice(0, count),
    );
    expect(active(s, "B").attachments).toHaveLength(protectedField ? count : 0);
    resume(s);
  },
);

test("GC-001257 fixed three flips deal forty per Head", () => {
  let s = start([chick, corvisquire, psychic, psychic, psychic], {
    B: [dragapultV],
    tape: [true, false, true],
  });
  s = evolve(cycle(attach(s, psychic)), corvisquire);
  s = attach(cycle(attach(s, psychic)), psychic);
  s = attack(s, "E3069");
  expect(s.progress.coins.at(-1)?.count).toBe(3);
  expect(active(s, "B").damageCounters).toBe(8);
  resume(s);
});

test("GC-001823 requires three units but counts every attached energy unit, including double", () => {
  let s = fixtureStart([cramorant, vmax, double, psychic, psychic], {
    B: [dragapultV],
    tape: [true, false, true, false],
  });
  s = evolve(cycle(pass(pass(attach(s, double)))), vmax);
  expect(moves(s)).not.toContain("E4902");
  s = attach(s, psychic);
  s = attach(cycle(s), psychic);
  s = attack(s, "E4902");
  expect(s.progress.coins.at(-1)?.count).toBe(4);
  expect(active(s, "B").damageCounters).toBe(16);
  resume(s);
});

test("GC-001823 zero energy cannot declare naturally; waived cost resolves without an empty coin group", () => {
  let s = fixtureStart([cramorant, vmax, waiver], { B: [dragapultV] });
  s = evolve(cycle(s), vmax);
  expect(moves(s)).not.toContain("E4902");
  s = tool(s, waiver);
  expect(moves(s)).toContain("E4902");
  s = attack(s, "E4902");
  expect(s.progress.coins).toEqual([]);
  expect(active(s, "B").damageCounters).toBe(0);
  resume(s);
});

test.each([
  [true, false],
  [false, false],
  [true, true],
] as const)("GC-001276 Shell heads=%s, opposing GC-001819 piercing=%s", (heads, piercing) => {
  let s = start([dragapultV, dragapultVmax, psychic], {
    B: [applin, psychic, chick],
    benchB: [2],
    tape: [heads],
  });
  s = pass(attach(s, psychic));
  s = attack(attach(s, psychic), "E2642");
  expect(s.modifiers.some((m) => m.kind === "prevent_attack_damage")).toBe(heads);
  s = piercing ? attack(evolve(s, dragapultVmax), "E2078") : attack(s, "D0614");
  expect(s.events.findLast((e) => e.type === "damage")?.trace.D6 ?? 0).toBe(
    piercing ? 60 : heads ? 0 : 30,
  );
  expect(s.modifiers.some((m) => m.kind === "prevent_attack_damage")).toBe(false);
  resume(s);
});
