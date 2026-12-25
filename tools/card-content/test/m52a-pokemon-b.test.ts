import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  checkInvariants,
  legalActions,
  queryEffectiveAbilities,
  top,
  type AbilitySlotId,
  type CardDefinition,
  type MatchState,
} from "@open-poke-dojo/engine";
import {
  active,
  attack,
  attach,
  cycle,
  evolve,
  hosts,
  invoke,
  pass,
  prints,
  prompt,
  resume,
  select,
  starter,
  target,
} from "./batch-fixture.js";
import { act, answer, permutation } from "./match.js";
import { profile, start } from "./m52a-fixture.js";

const psychic = 14;
const metal = 17;
const darkness = 16;
const clefairy = 5203;
const sinistea = 5206;
const dragapult = 5209;
const gas = 5211;
const meowth = 5212;
const perrserker = 5213;
const hoothoot = 5215;

function syntheticBase(key: string, name: string) {
  const draftId = "Y582";
  const candidate = { ...profile, content: structuredClone(profile.content) };
  // Draft cards are intentionally not admitted into the playable format without
  // their exact source predecessors. Preserve the exact source rule here.
  const draft = JSON.parse(
    readFileSync(new URL("./fixtures/m52a-" + draftId + ".json", import.meta.url), "utf8"),
  ) as {
    prints: { printId: number }[];
    revisions: { definition: CardDefinition }[];
  };
  const definition = draft.revisions[0]!.definition;
  candidate.content.definitions[draftId] = definition;
  for (const { printId } of draft.prints) {
    candidate.content.prints[printId] = {
      printId,
      gameplayId: definition.gameplayId,
      formats: ["era-cs1.5c-practice"],
    };
  }
  const def = candidate.content.definitions[key]!;
  if (def.category !== "pokemon") throw Error("expected Pokemon");
  def.name = name;
  return candidate;
}

test("Clefairy applies sleep and deals ten damage with its second attack", () => {
  let s = start([clefairy, psychic], { B: [hoothoot], tape: [false] });
  s = attack(cycle(attach(s, psychic)), "E3249");
  expect(active(s, "B").conditions.exclusive?.kind).toBe("sleep");
  resume(s);
  s = attack(cycle(attach(start([clefairy, psychic], { B: [hoothoot] }), psychic)), "D0612");
  expect(active(s, "B").damageCounters).toBe(1);
  resume(s);
});

test("Sinistea places two counters rather than dealing attack damage", () => {
  let s = start([sinistea, psychic], { B: [hoothoot, clefairy], benchB: [1] });
  s = attack(cycle(attach(s, psychic)), "E1972");
  if (s.stack.length) s = target(resume(s), 0);
  expect(active(s, "B").damageCounters).toBe(2);
  expect(s.players.B.bench[0]!.damageCounters).toBe(0);
  expect(s.events.some((e) => e.type === "damage")).toBe(false);
  resume(s);
});

test("Hoothoot lets the rival choose which bench replaces Active, and wing attack deals twenty", () => {
  let s = start([hoothoot, psychic], { B: [clefairy, meowth], benchB: [1] });
  s = attack(cycle(attach(s, psychic)), "E4436");
  expect(prompt(s, "B").kind).toBe("select_target");
  s = answer(resume(s), "B", { kind: "select_target", target: String(prompt(s, "B").options[0]) });
  expect(s.instances[top(active(s, "B"))]!.printId).toBe(meowth);
  resume(s);
  s = start([hoothoot, psychic, psychic], { B: [clefairy] });
  s = attach(cycle(attach(s, psychic)), psychic);
  s = attack(s, "D0617");
  expect(active(s, "B").damageCounters).toBe(2);
  resume(s);
});

test("Evolution Roar demands two hand cards, reveals the named evolution and consumes entity quota", () => {
  let s = start([meowth, psychic, psychic], { tail: [perrserker], tape: [permutation(45)] });
  expect(hosts(s, "F0565")).toEqual([0]);
  s = invoke(s, "F0565");
  expect(prompt(s)).toMatchObject({ min: 2, max: 2, zone: "hand" });
  s = select(resume(s), psychic, psychic);
  expect(prompt(s)).toMatchObject({ zone: "deck", min: 0, max: 1 });
  s = select(resume(s), perrserker);
  expect(prints(s, s.players.A.hand)).toContain(perrserker);
  expect(s.events.some((e) => e.type === "cardsRevealed")).toBe(true);
  expect(prints(s, s.players.A.discard)).toEqual([psychic, psychic]);
  expect(hosts(s, "F0565")).toEqual([]);
  resume(s);
  // The declaration query must reject an unaffordable ability even before opening its prompt.
  for (const handCount of [0, 1]) {
    const count = 4 - handCount;
    const benchA = Array.from({ length: count - 1 }, (_, i) => i + 1);
    let low = start(Array<number>(count).fill(meowth), {
      benchA,
      tape: [permutation(46), permutation(46)],
    });
    for (const host of [1, 2]) {
      low = select(invoke(low, "F0565", host), psychic, psychic);
      if (low.stack.length) low = select(low);
    }
    expect(low.players.A.hand).toHaveLength(handCount);
    expect(checkInvariants(low)).toEqual([]);
    expect(legalActions(low, "A").some((a) => a.kind === "ability" && a.slot === "F0565")).toBe(
      false,
    );
    resume(low);
  }
});

test("Scratch and Metal Claw use printed costs; Steely Spirit adds twenty to allied Metal attacks", () => {
  let s = start([meowth, meowth, perrserker, metal, metal, metal], { B: [hoothoot], benchA: [1] });
  s = attach(cycle(attach(s, metal)), metal);
  s = evolve(s, perrserker, 1);
  s = attack(s, "D0615");
  expect(active(s, "B").damageCounters).toBe(4);
  resume(s);
  s = start([meowth, perrserker, metal, metal, metal], { B: [hoothoot, clefairy], benchB: [1] });
  s = evolve(cycle(attach(s, metal)), perrserker);
  s = attach(cycle(attach(s, metal)), metal);
  s = attack(s, "D0616");
  expect(s.events.some((e) => e.type === "damage" && e.trace.D6 === 90)).toBe(true);
  resume(s);
});

function abilities(s: MatchState, seat: "A" | "B") {
  return queryEffectiveAbilities(s, active(s, seat)).map((a) => a.id);
}

test("Poison gas suppresses opponents only while Active, not the same gas, and poison places four counters", () => {
  const candidate = syntheticBase("P163", "瓦斯弹");
  const open = starter(candidate, meowth, darkness);
  let s = open([hoothoot, gas, meowth, darkness, darkness, darkness], {
    B: [hoothoot, gas, meowth],
    benchA: [2],
    benchB: [2],
  });
  s = evolve(cycle(attach(s, darkness)), gas);
  expect(abilities(s, "A")).toContain("F0364");
  expect(queryEffectiveAbilities(s, s.players.A.bench[0]!).map((a) => a.id)).toContain("F0565");
  expect(queryEffectiveAbilities(s, s.players.B.bench[0]!)).toEqual([]);
  s = pass(attach(s, darkness));
  s = evolve(s, gas);
  expect(abilities(s, "B")).toContain("F0364");
  expect(queryEffectiveAbilities(s, s.players.A.bench[0]!)).toEqual([]);
  s = attach(pass(s), darkness);
  s = attack(s, "E0527");
  expect(active(s, "B").conditions.poison?.counters).toBe(4);
  expect(active(s, "B").damageCounters).toBe(4);
  s = act(pass(s), { kind: "retreat", bench: 0, discard: [0, 1, 2] });
  expect(queryEffectiveAbilities(s, s.players.B.bench[0]!).map((a) => a.id)).toContain("F0565");
  resume(s);
});

test("Dragapult has three prizes, pierces defender effects, and freely allocates five bench counters", () => {
  const candidate = { ...profile, content: structuredClone(profile.content) };
  // Y580 and Y581 use their admitted definitions; only the defender is modified.
  const def = candidate.content.definitions.P163!;
  if (def.category !== "pokemon") throw Error("expected Pokemon");
  def.hp = 300;
  def.abilities = [
    {
      id: "fixture-defense" as AbilitySlotId,
      name: "Fixture protection",
      staticModifiers: [{ kind: "damage_in", delta: -30, scope: "self" }],
    },
  ];
  const open = starter(candidate, hoothoot, psychic);
  let s = open([5208, dragapult, psychic, psychic], {
    B: [hoothoot, meowth, meowth],
    benchB: [1, 2],
  });
  s = evolve(cycle(attach(s, psychic)), dragapult);
  s = attack(s, "E2078");
  expect(active(s, "B").damageCounters).toBe(6);
  s = attach(pass(s), psychic);
  s = attack(s, "E2183");
  expect(prompt(s)).toMatchObject({ kind: "allocate_counters", total: 5 });
  s = answer(resume(s), "A", { kind: "allocate_counters", allocations: [2, 3] });
  expect(s.players.B.bench.map((e) => e.damageCounters)).toEqual([2, 3]);
  expect(active(s, "B").damageCounters).toBe(16);
  expect(candidate.content.definitions.Y581).toMatchObject({ prizes: 3, ruleTags: ["VMAX"] });
  resume(s);
});
