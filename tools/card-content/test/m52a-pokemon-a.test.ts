import { expect, test } from "vitest";
import type { CardDefinition } from "@open-poke-dojo/engine";
import {
  active,
  attach,
  attack,
  can,
  cycle,
  evolve,
  invoke,
  moves,
  pass,
  play,
  prints,
  prompt,
  resume,
  select,
  starter,
  target,
} from "./batch-fixture.js";
import { act, answer, hand, permutation } from "./match.js";
import { profile } from "./m52a-fixture.js";

const grass = "cn:10",
  water = "cn:12",
  lightning = "cn:13",
  psychic = "cn:14";
const wall = "cn:990001",
  anchor = "cn:5184",
  apple = "cn:5190",
  supporter = "cn:990004";
const item = "cn:5227";

// Use the admitted evolution chains, with only a test-only neutral high-HP opponent
// and supporter for deterministic scenarios.
const fixture = { ...profile, content: structuredClone(profile.content) };
function addFixture(id: string, fields: object) {
  const gameplayId = "fixture." + id;
  const d = {
    gameplayId,
    definitionId: gameplayId + ".v1",
    ...fields,
  } as unknown as CardDefinition;
  fixture.content.definitions[gameplayId] = d;
  fixture.content.prints[id] = {
    gameplayId: d.gameplayId,
    printId: id,
    formats: [fixture.rules.format!],
  };
}
function basic(name: string) {
  return {
    name,
    category: "pokemon",
    basic: true,
    stage: "basic",
    hp: 500,
    attribute: 11,
    retreat: 1,
    weakness: null,
    resistance: null,
    abilities: [],
    attacks: [{ id: "fixture.hit", name: "Hit", cost: [11], damage: 50 }],
  };
}
addFixture(wall, basic("Fixture target"));
addFixture(supporter, {
  name: "Fixture supporter",
  category: "trainer",
  subtype: "supporter",
  effect: [{ kind: "draw_cards", count: 1 }],
  requires: "none",
});
const start = starter(fixture, wall, psychic);

test("Blipbug bite and Dottler reflection expire before the second opposing attack", () => {
  let s = start(["cn:5186", "cn:5187", grass, grass], { B: [wall, psychic] });
  s = pass(attach(s, grass));
  s = pass(attach(s, psychic));
  s = attack(s, "D0605");
  expect(active(s, "B").damageCounters).toBe(2);
  s = pass(s);
  s = evolve(s, "cn:5187");
  s = attack(s, "E0273");
  s = attack(s, "fixture.hit");
  expect(active(s).damageCounters).toBe(1);
  s = attach(s, grass);
  s = attack(s, "D0606");
  expect(active(s, "B").damageCounters).toBe(5);
  s = attack(s, "fixture.hit");
  expect(active(s).damageCounters).toBe(6);
  resume(s);
});

test("Galarian Mr Mime reduces incoming attack damage by thirty", () => {
  let s = start(["cn:5193", water, water], { B: [wall, psychic] });
  s = pass(attach(s, water));
  s = pass(attach(s, psychic));
  s = attack(s, "E1650");
  s = attack(s, "fixture.hit");
  expect(active(s).damageCounters).toBe(2);
  s = attack(attach(s, water), "D0608");
  expect(active(s, "B").damageCounters).toBe(3);
  resume(s);
});

test("Chinchou slap", () => {
  let s = start(["cn:5198", lightning, lightning]);
  s = attack(attach(cycle(attach(s, lightning)), lightning), "D0220");
  expect(active(s, "B").damageCounters).toBe(3);
  resume(s);
});

test("Dhelmise VMAX target selection and next-own-turn attack lock", () => {
  let s = start([anchor, "cn:5185", grass, grass, grass], { B: [wall, wall], benchB: [1] });
  s = attach(s, grass);
  s = evolve(cycle(s), "cn:5185");
  s = attach(s, grass);
  s = attach(cycle(s), grass);
  s = attack(s, "E4905");
  expect(active(s, "B").damageCounters).toBe(24);
  expect(moves(s)).not.toContain("E4905");
  s = pass(s);
  expect(moves(s)).toContain("E4680");
  expect(moves(s)).not.toContain("E4905");
  s = target(resume(attack(s, "E4680")), 1);
  expect(s.players.B.bench[0]!.damageCounters).toBe(9);
  s = pass(s);
  expect(moves(s)).toContain("E4905");
  resume(s);
});

test.each([true, false])("Toxel paralysis follows coin %s", (heads) => {
  let s = start(["cn:5201", lightning], { tape: [heads] });
  s = attack(cycle(attach(s, lightning)), "E4042");
  expect(active(s, "B").damageCounters).toBe(1);
  expect(active(s, "B").conditions.exclusive?.kind).toBe(heads ? "paralysis" : undefined);
  resume(s);
});

test("Toxtricity damages active and every bench, poisons active only, then headbutts", () => {
  let s = start(["cn:5201", "cn:5202", lightning, lightning, lightning], {
    B: [wall, wall, wall],
    benchB: [1, 2],
  });
  s = evolve(cycle(attach(s, lightning)), "cn:5202");
  s = attack(s, "E3755");
  expect(active(s, "B").damageCounters).toBe(3);
  expect(active(s, "B").conditions.poison?.counters).toBe(1);
  expect(s.players.B.bench.map((e) => e.damageCounters)).toEqual([2, 2]);
  expect(s.players.B.bench.every((e) => !e.conditions.poison)).toBe(true);
  s = attach(pass(s), lightning);
  s = attack(attach(cycle(s), lightning), "D0611");
  expect(active(s, "B").damageCounters).toBe(16);
  resume(s);
});

test("Vikavolt item lock expires next turn and Super Zap Cannon selects two energies", () => {
  let s = start(["cn:5200", lightning, lightning, lightning], {
    B: [wall, item],
    tail: [],
    tape: [],
  });
  s = attach(s, lightning);
  s = attach(cycle(s), lightning);
  expect(can(pass(s), item)).toBe(true);
  s = attack(s, "E4480");
  expect(can(s, item)).toBe(false);
  s = attack(attach(pass(s), lightning), "E4292");
  expect(prompt(s)).toMatchObject({ zone: "attachment", requiredUnits: 2 });
  s = select(resume(s), lightning, lightning);
  expect(active(s).attachments).toHaveLength(1);
  expect(active(s, "B").damageCounters).toBe(24);
  expect(can(s, item)).toBe(true);
  resume(s);
});

test("Eldegoss hand-to-bench returns supporter and Floof Up may decline or shuffle itself", () => {
  let s = start([wall, "cn:5189", supporter, psychic, psychic], { tape: [permutation(44)] });
  s = cycle(s);
  s = play(s, supporter);
  s = act(s, { kind: "play", card: hand(s, "A", "cn:5189") });
  s = answer(s, "A", { kind: "choose_option", option: 1 });
  s = select(resume(s), supporter);
  expect(prints(s, s.players.A.hand)).toContain(supporter);
  s = attach(s, psychic, 1);
  s = attach(cycle(s), psychic, 1);
  // Use a second fixture branch with Eldegoss Active for exact attack replay.
  resume(s);
  let striker = start(["cn:5189", wall, psychic, psychic], {
    benchA: [1],
    tape: [permutation(48)],
  });
  striker = attack(attach(cycle(attach(striker, psychic)), psychic), "E2956");
  expect(active(striker, "B").damageCounters).toBe(5);
  const declined = answer(striker, "A", { kind: "choose_option", option: 0 });
  expect(active(declined).attachments).toHaveLength(2);
  resume(declined);
  const shuffled = answer(striker, "A", { kind: "choose_option", option: 1 });
  expect(prints(shuffled, shuffled.players.A.deck)).toContain("cn:5189");
  resume(shuffled);
});

test.each([true, false])("Flapple Acid Spray follows coin %s", (heads) => {
  let s = start([apple, "cn:5191", psychic, psychic], { B: [wall, psychic], tape: [heads] });
  s = pass(attach(s, psychic));
  s = pass(attach(s, psychic));
  s = attack(attach(evolve(s, "cn:5191"), psychic), "E1372");
  if (heads) s = select(resume(s), psychic);
  expect(active(s, "B").damageCounters).toBe(6);
  expect(active(s, "B").attachments).toHaveLength(heads ? 0 : 1);
  resume(s);
});

test("Flapple Apple Drop places counters then shuffles all form layers and attachments", () => {
  let s = start([wall, apple, "cn:5191", psychic], { benchA: [1], tape: [permutation(48)] });
  s = evolve(cycle(attach(s, psychic, 1)), "cn:5191", 1);
  s = target(resume(invoke(s, "F0318", 1)), 0);
  expect(active(s, "B").damageCounters).toBe(2);
  expect(s.players.A.bench).toHaveLength(0);
  expect(prints(s, s.players.A.deck)).toEqual(expect.arrayContaining([apple, "cn:5191", psychic]));
  resume(s);
});
