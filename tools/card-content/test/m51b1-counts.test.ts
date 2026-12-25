import { expect, test } from "vitest";
import {
  attackBaseDamage,
  lookup,
  pokemon,
  queryStaticConditionImmunity,
  readMatch,
  type MatchState,
} from "@open-poke-dojo/engine";
import {
  active,
  attack,
  attach,
  cycle,
  evolve,
  moves,
  outside,
  pass,
  play,
  prompt,
  resume,
  select,
} from "./batch-fixture.js";
import { act, hand } from "./match.js";
import { start } from "./m51a-fixture.js";

const psychic = 12655,
  lightning = 12654,
  darkness = 12657,
  fighting = 12656;
const fennekin = 13081,
  braixen = 13082,
  delphox = 13083,
  pachirisu = 13090;
const dreepy = 13097,
  drakloak = 13098,
  dragapult = 13099,
  machamp = 13100,
  vmax = 13101;
const absol = 13109,
  morpeko = 13110,
  fusion = 13093,
  meow = 13094,
  tablet = 13121;
function base(s: MatchState, slot: string) {
  const host = active(s),
    move = pokemon(s, host).attacks.find((a) => a.id === slot)!;
  return attackBaseDamage(s, host, move, move);
}
function damage(s: MatchState) {
  return s.events.findLast((e) => e.type === "damage")?.trace.D1;
}

test("Braixen and Delphox count the exact named cards in own discard, not hand or foe discard", () => {
  let s = start([fennekin, braixen, delphox, psychic, psychic], { B: [machamp] });
  s = attach(s, psychic);
  s = attach(evolve(cycle(s), braixen), psychic);
  expect(base(s, "E1389")).toBe(0);
  // Serena is deliberately deferred to M5.1b-2. This detached calculation probe
  // uses actual physical instances with a test-only matching name, not a playable
  // placeholder definition or invented Serena effect in the practice release.
  const probe = structuredClone(s);
  const discarded = probe.players.A.hand.splice(0, 2);
  const definition = lookup(probe.config.content, probe.instances[discarded[0]!]!.printId);
  definition.name = "\u838e\u8389\u5a1c";
  probe.players.A.discard.push(...discarded);
  const expected =
    60 *
    discarded.filter(
      (id) =>
        lookup(probe.config.content, probe.instances[id]!.printId).name === "\u838e\u8389\u5a1c",
    ).length;
  expect(expected).toBeGreaterThan(0);
  expect(base(probe, "E1389")).toBe(expected);
  probe.players.A.hand.push(...probe.players.A.discard.splice(0));
  expect(base(probe, "E1389")).toBe(0);
  s = attack(s, "E1389");
  s = evolve(pass(s), delphox);
  expect(base(s, "E2893")).toBe(0);
  s = attack(s, "E2893");
  expect(active(s, "B").damageCounters).toBe(0);
  resume(s);
});

test("Delphox Energy Crush counts real opposing Active and Bench units, excluding friendly units", () => {
  let s = start([fennekin, braixen, delphox, psychic, psychic], {
    B: [machamp, meow, psychic, psychic],
    benchB: [1],
  });
  s = attach(s, psychic);
  s = attach(pass(s), psychic);
  s = attach(evolve(pass(s), braixen), psychic);
  s = attach(pass(s), psychic, 1);
  s = evolve(pass(s), delphox);
  expect(base(s, "E2672")).toBe(100);
  s = attack(s, "E2672");
  expect(damage(s)).toBe(100);
  expect(active(s, "B").damageCounters).toBe(10);
  resume(s);
});

test("Pachirisu counts only allied Lightning Benched Pokemon and has paralysis-only immunity", () => {
  let s = start([pachirisu, 13088, 13091, meow, lightning, psychic], {
    benchA: [1, 2, 3],
    B: [machamp, 13090],
    benchB: [1],
  });
  const host = active(s);
  expect(base(s, "E0214")).toBe(50);
  expect(pokemon(s, host).attacks[0]?.ignoreWeakness).toBe(true);
  expect(queryStaticConditionImmunity(s, host, "paralysis")).toBe(true);
  expect(queryStaticConditionImmunity(s, host, "sleep")).toBe(false);
  expect(queryStaticConditionImmunity(s, host, "poison")).toBe(false);
  expect(queryStaticConditionImmunity(s, s.players.A.bench[0]!, "paralysis")).toBe(false);
  s = attach(s, lightning);
  s = attach(cycle(s), psychic);
  s = attack(s, "E0214");
  expect(damage(s)).toBe(50);
  resume(s);
});

test("Dragapult counts itself and friendly Fusion Strike entities, not other side or evolution layers", () => {
  let s = start([dreepy, drakloak, dragapult, fusion, meow, psychic], {
    benchA: [3, 4],
    B: [machamp, fusion],
    benchB: [1],
  });
  s = attach(s, psychic);
  s = evolve(cycle(s), drakloak);
  s = evolve(cycle(s), dragapult);
  expect(active(s).layers).toHaveLength(3);
  expect(base(s, "E2264")).toBe(60);
  s = attack(s, "E2264");
  expect(damage(s)).toBe(60);
  resume(s);
});

test.each([
  [false, "E0603", 50, 100],
  [true, "E1785", 80, 220],
] as const)(
  "Machamp V/VMAX %s Revenge Buster only enables bonus after own bench takes damage",
  (evolved, slot, normal, boosted) => {
    let s = start([machamp, vmax, meow, fennekin, fighting, psychic], {
      benchA: [2, 3],
      B: [absol, darkness],
    });
    s = attach(s, fighting);
    if (evolved) {
      // The future form's condition uses the current field, not the printed bench.
      const def = lookup(s.config.content, vmax);
      if (def.category !== "pokemon") throw Error("expected VMAX");
      const move = def.attacks.find((a) => a.id === slot)!;
      expect(attackBaseDamage(s, active(s), move, move)).toBe(normal);
    } else expect(base(s, slot)).toBe(normal);
    s = attach(pass(s), darkness);
    s = attack(s, "E0327");
    expect(active(s).damageCounters).toBe(1);
    expect(s.players.A.bench.map((e) => e.damageCounters)).toEqual([1, 1]);
    if (evolved) s = evolve(s, vmax);
    expect(base(s, slot)).toBe(boosted);
    const edge = structuredClone(s);
    for (const host of edge.players.A.bench) host.damageCounters = 0;
    expect(active(edge).damageCounters).toBe(1);
    expect(base(edge, slot)).toBe(normal);
    s = attack(attach(s, psychic), slot);
    expect(damage(s)).toBe(boosted);
    resume(s);
  },
);

test("Absol damage reaches every opponent, never prompts for bench choice, and Deep Wound checks Active only", () => {
  let s = start([absol, darkness, psychic], {
    B: [machamp, meow, fennekin],
    benchB: [1, 2],
  });
  expect(base(s, "E0324")).toBe(50);
  s = attach(s, darkness);
  s = attack(cycle(s), "E0327");
  expect(active(s, "B").damageCounters).toBe(1);
  expect(s.players.B.bench.map((e) => e.damageCounters)).toEqual([1, 1]);
  expect(s.events.filter((e) => e.type === "damage").map((e) => e.trace.D6)).toEqual([10, 10, 10]);
  s = attach(pass(resume(s)), psychic);
  expect(base(s, "E0324")).toBe(120);
  const edge = structuredClone(s);
  active(edge, "B").damageCounters = 0;
  expect(base(edge, "E0324")).toBe(50);
  s = attack(s, "E0324");
  expect(damage(s)).toBe(120);
  resume(s);
});

function morpekoOpening() {
  let s = start(
    [
      morpeko,
      meow,
      fusion,
      fennekin,
      dreepy,
      darkness,
      tablet,
      ...Array<number>(6).fill(psychic),
      meow,
      tablet,
    ],
    { benchA: [1, 2, 3, 4], B: [machamp] },
  );
  s = attach(s, darkness);
  s = play(s, tablet);
  return cycle(act(s, { kind: "play", card: hand(s, "A", meow) }));
}
test.each([false, true])("Morpeko's Empty Belly damage tracks own empty hand (%s)", (empty) => {
  let s = morpekoOpening();
  if (empty) s = play(s, tablet);
  expect(s.players.A.hand.length).toBe(empty ? 0 : 1);
  expect(moves(s)).toContain("E0508");
  expect(base(s, "E0508")).toBe(empty ? 110 : 20);
  s = attack(s, "E0508");
  expect(damage(s)).toBe(empty ? 110 : 20);
  expect(s.events.filter((e) => e.type === "cardsInspected")).toEqual([]);
  for (const observer of outside)
    expect(readMatch(s, observer)).toMatchObject({ prompt: null, viewing: null });
  resume(s);
});

test("Morpeko recovers a public discarded Item and supports intermediate JSON restore", () => {
  let s = morpekoOpening();
  s = attack(s, "E0450");
  const choice = prompt(s);
  expect(choice.zone).toBe("discard");
  expect(
    choice.candidates?.filter((c) => choice.options.includes(c.searchRef)).map((c) => c.print),
  ).toEqual([tablet]);
  s = select(resume(s), tablet);
  expect(s.players.A.hand.map((id) => s.instances[id]!.printId)).toEqual([tablet, tablet]);
  resume(s);
});
