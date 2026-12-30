import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import { legalActions, readMatch, type MatchState } from "@open-poke-dojo/engine";
import {
  active,
  actions,
  attack,
  attach,
  cycle,
  evolve,
  hosts,
  invoke,
  moves,
  outside,
  pass,
  prints,
  prompt,
  reject,
  resume,
  select,
  target,
} from "./batch-fixture.js";
import { act, answer, hand, permutation } from "./match.js";
import { profile, release, format, start } from "./m51a-fixture.js";

const psychic = "cn:12655";
const lightning = "cn:12654";
const fighting = "cn:12656";
const darkness = "cn:12657";
const meow = "cn:13094";
const support = "cn:13124";
const bird = "cn:13087";

// The source's same yoren code describes a species, not interchangeable rules.
test("CSVE1C2 exact print identities keep the different Oricorio and Dreepy lines independent", () => {
  for (const [id, key, attribute, hp] of [
    ["cn:13084", "GC-001178", 2, 90],
    ["cn:13096", "GC-001179", 5, 90],
    ["cn:13097", "GC-001328", 5, 60],
    ["cn:13098", "GC-001330", 5, 90],
  ] as const) {
    expect(profile.content.prints[id]?.gameplayId).toBe(key);
    expect(profile.content.definitions[key]).toMatchObject({ attribute, hp });
    for (const [name, old] of Object.entries(release.profiles)) {
      if (name === format || name === "era-csv3c") {
        // era-csv3c (2025-05-16, E/F/G) mounts CSVE1C2 (2025-04-18) via source-policy with identical exact print bindings.
        expect(old.content.prints[id]?.gameplayId).toBe(key);
        expect(old.content.definitions[key]).toMatchObject({ attribute, hp });
      } else {
        expect(old.content.prints[id]).toBeUndefined();
      }
    }
  }
  expect(profile.content.definitions["GC-001178"]?.ruleTags).toContain("fusion_strike");
  expect(profile.content.definitions["GC-001179"]?.ruleTags).toContain("fusion_strike");
});

test("Fennekin's search filters Supporters; candidates remain private and chosen card is revealed", () => {
  let s = start(["cn:13081", psychic], { tail: [support], tape: [permutation(44).reverse()] });
  s = attack(cycle(attach(s, psychic)), "E0112");
  const p = prompt(s);
  expect(p).toMatchObject({ kind: "select_cards", zone: "deck", min: 0, max: 1 });
  expect(p.candidates?.filter((c) => p.options.includes(c.searchRef)).map((c) => c.print)).toEqual([
    support,
  ]);
  const bad = p.candidates!.find((c) => c.print === psychic)!;
  reject(s, [bad.searchRef]);
  for (const observer of outside) {
    const projection = readMatch(s, observer, DEFAULT_RULE_SCRIPTS);
    expect(projection).toMatchObject({ prompt: null, promptMeta: null, viewing: null });
    expect(JSON.stringify(projection)).not.toContain(String(p.options[0]));
  }
  s = select(resume(s), support);
  expect(prints(s, s.players.A.hand)).toContain(support);
  expect(s.events.some((e) => e.type === "cardsRevealed")).toBe(true);
  expect(s.players.A.deckEpoch).toBeGreaterThan(0);
  resume(s);
});

test("Zapdos adds ten only to allied Basic Lightning attacks against Active, excluding itself", () => {
  let s = start(["cn:13091", bird, lightning], { benchA: [1], B: [meow] });
  s = attack(cycle(attach(s, lightning)), "E1042");
  expect(active(s, "B").damageCounters).toBe(4);
  resume(s);

  s = start([bird, bird, lightning, lightning, lightning], { benchA: [1], B: ["cn:13108"] });
  s = attach(s, lightning);
  s = attach(cycle(s), lightning);
  s = attach(cycle(s), lightning);
  s = attack(s, "D0691");
  // Zapdos has no damage bonus from another Zapdos.
  expect(active(s, "B").damageCounters).toBe(11);
  resume(s);
});

test("Zeraora counts actual evolution, not only the name or printed HP", () => {
  let s = start(["cn:13091", lightning], { B: [meow, "cn:13095"] });
  s = attach(s, lightning);
  s = pass(cycle(s));
  s = evolve(s, "cn:13095");
  s = answer(s, "B", { kind: "choose_option", option: 0 });
  s = pass(s);
  s = attack(s, "E1042");
  expect(active(s, "B").damageCounters).toBe(6);
  resume(s);
});

test("Mareep's attack reduces damage only on the affected opposing entity's next turn", () => {
  let s = start(["cn:13088", psychic], { B: [meow, psychic] });
  s = cycle(attach(s, psychic));
  s = attack(s, "E0025");
  s = attach(s, psychic);
  s = attack(s, "D1158");
  expect(active(s).damageCounters).toBe(0);
  s = pass(s);
  s = attack(s, "D1158");
  expect(active(s).damageCounters).toBe(1);
  resume(s);
});

test("Flaaffy attaches Lightning from discard to bench only, consumes once-per-turn quota", () => {
  let s = start(["cn:13088", "cn:13089", "cn:13091", meow, lightning, lightning], {
    benchA: [2, 3],
  });
  s = attach(s, lightning);
  s = attach(cycle(s), lightning);
  s = act(s, { kind: "retreat", bench: 0, discard: [0, 1] });
  s = evolve(s, "cn:13089", 1);
  expect(hosts(s, "F0027")).toEqual([1]);
  s = invoke(s, "F0027", 1);
  expect(prompt(s)).toMatchObject({ zone: "discard", min: 1, max: 1 });
  s = select(s, lightning);
  expect(prompt(s).options.map((o) => String(o).split("-").at(-1))).toEqual(["1", "2"]);
  s = target(resume(s), 1);
  expect(
    prints(
      s,
      s.players.A.bench[1]!.attachments.map((a) => a.card),
    ),
  ).toEqual([lightning]);
  expect(hosts(s, "F0027")).toEqual([]);
  s = cycle(s);
  expect(hosts(s, "F0027")).toEqual([1]);
  resume(s);
});

test("Meowstic may decline an evolution trigger or privately select one/two Supporters", () => {
  const before = cycle(
    start([meow, "cn:13095"], { tail: [support, support], tape: [permutation(43)] }),
  );
  const pending = evolve(before, "cn:13095");
  expect(prompt(pending)).toMatchObject({ kind: "choose_option" });
  const declined = answer(pending, "A", { kind: "choose_option", option: 0 });
  expect(declined.players.A.deck.length).toBe(before.players.A.deck.length);
  const searched = answer(pending, "A", { kind: "choose_option", option: 1 });
  const p = prompt(searched);
  expect(p).toMatchObject({ zone: "deck", min: 0, max: 2 });
  expect(p.candidates?.filter((c) => p.options.includes(c.searchRef)).map((c) => c.print)).toEqual([
    support,
    support,
  ]);
  for (const observer of outside)
    expect(readMatch(searched, observer, DEFAULT_RULE_SCRIPTS)).toMatchObject({
      prompt: null,
      viewing: null,
    });
  const resolved = select(resume(searched), support, support);
  expect(prints(resolved, resolved.players.A.hand).filter((x) => x === support)).toHaveLength(2);
  expect(hosts(resolved, "F0437")).toEqual([]);
  resume(declined);
  resume(resolved);
});

test("Psychic Oricorio fetches both card types from one private prompt", () => {
  let s = start(["cn:13096", psychic], {
    tail: [meow, support],
    tape: [permutation(43).reverse()],
  });
  s = attack(cycle(attach(s, psychic)), "E3844");
  const p = prompt(s);
  expect(p.candidates?.filter((c) => p.options.includes(c.searchRef)).map((c) => c.print)).toEqual([
    meow,
    support,
  ]);
  expect(s.events.filter((e) => e.type === "cardsRevealed")).toHaveLength(0);
  s = select(resume(s), meow, support);
  expect(prints(s, s.players.A.hand)).toEqual(expect.arrayContaining([meow, support]));
  expect(s.events.filter((e) => e.type === "cardsRevealed")).toHaveLength(1);
  expect(s.events.filter((e) => e.type === "deckShuffled" && e.seat === "A")).toHaveLength(1);
  resume(s);
});

test("Dreepy forbids retreat and Drakloak switches itself after damaging the opponent", () => {
  let s = start(["cn:13097", "cn:13098", meow, psychic, psychic], {
    benchA: [2],
    B: [meow, meow, psychic],
    benchB: [1],
  });
  s = attack(cycle(attach(s, psychic)), "E2612");
  s = attach(s, psychic);
  expect(actions(s).filter((a) => a.kind === "retreat")).toEqual([]);
  s = pass(s);
  s = attach(evolve(s, "cn:13098"), psychic);
  s = attack(s, "E1955");
  expect(active(s, "B").damageCounters).toBe(4);
  s = target(resume(s), 0);
  expect(s.instances[active(s).layers.at(-1)!.card]!.printId).toBe(meow);
  resume(s);
});

test.each([0, 1])("Galarian Zapdos enters from hand and optional attack cost %i", (option) => {
  let s = start([meow, "cn:13102", fighting, fighting, fighting, psychic], { B: ["cn:13108"] });
  s = act(s, { kind: "play", card: hand(s, "A", "cn:13102") });
  expect(prompt(s)).toMatchObject({ zone: "hand", min: 0, max: 2 });
  s = select(s, fighting, fighting);
  expect(
    prints(
      s,
      s.players.A.bench[0]!.attachments.map((a) => a.card),
    ),
  ).toEqual([fighting, fighting]);
  s = attach(s, psychic);
  s = act(s, { kind: "retreat", bench: 0, discard: [0] });
  s = attach(cycle(s), fighting);
  expect(moves(s)).toContain("E0990");
  s = attack(s, "E0990");
  expect(active(s, "B").damageCounters).toBe(7);
  s = answer(resume(s), "A", { kind: "choose_option", option });
  expect(active(s).attachments).toHaveLength(option ? 0 : 3);
  expect(active(s, "B").conditions.exclusive?.kind).toBe(option ? "paralysis" : undefined);
  resume(s);
});

test.each([true, false])("Ekans Acid Bomb coin %s controls opponent energy discard", (heads) => {
  let s = start(["cn:13106", darkness, darkness], { B: ["cn:13108", psychic], tape: [heads] });
  s = attach(s, darkness);
  s = pass(s);
  s = attach(s, psychic);
  s = pass(s);
  s = attack(attach(s, darkness), "E1371");
  expect(active(s, "B").damageCounters).toBe(3);
  if (heads) {
    expect(prompt(s)).toMatchObject({ zone: "attachment", exact: 1 });
    s = select(resume(s), psychic);
  }
  expect(active(s, "B").attachments).toHaveLength(heads ? 0 : 1);
  resume(s);
});

test("Skwovet can return its hand before drawing from an initially empty deck", () => {
  const s = start(["cn:13114", psychic]);
  expect(hosts(s, "F0073")).toEqual([0]);
  const edge: MatchState = structuredClone(s);
  edge.players.A.discard.push(...edge.players.A.deck.splice(0));
  expect(edge.players.A.hand.length).toBeGreaterThan(0);
  expect(
    legalActions(edge, "A", DEFAULT_RULE_SCRIPTS).some(
      (a) => a.kind === "ability" && a.slot === "F0073",
    ),
  ).toBe(true);
  edge.players.A.discard.push(...edge.players.A.hand.splice(0));
  expect(
    legalActions(edge, "A", DEFAULT_RULE_SCRIPTS).some(
      (a) => a.kind === "ability" && a.slot === "F0073",
    ),
  ).toBe(false);
});
