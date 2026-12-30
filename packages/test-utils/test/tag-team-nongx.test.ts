import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { readFileSync } from "node:fs";
import { expect, test } from "vitest";
import {
  advanceMatch,
  lookup,
  readMatch,
  type CardDefinition,
  type MatchState,
} from "@open-poke-dojo/engine";
import { definition } from "../../cards/src/package/definition.js";
import { command, currentPrompt, opening } from "../src/index.js";
import {
  act,
  actions,
  active,
  answer,
  attack,
  attach,
  cold,
  config,
  cycle,
  evolve,
  pass,
  ref,
  stadium,
  use,
} from "./scenarios.js";

const ids = [
  "GC-000621",
  "GC-000620",
  "GC-001849",
  "GC-001838",
  "GC-001233",
  "GC-001853",
  "GC-001846",
  "GC-001234",
  "GC-001840",
  "GC-001845",
  "GC-001808",
  "GC-001749",
  "GC-001735",
];
const records = ids.map((id) => {
  const data = JSON.parse(
    readFileSync(new URL("../../../content/source/cards/" + id + ".json", import.meta.url), "utf8"),
  );
  const parsed = definition.parse(data.revisions[0].definition) as CardDefinition;
  return { printId: data.prints[0].printId as string, parsed };
});
function fixture(...args: Parameters<typeof config>) {
  const c = config(...args);
  for (const { printId, parsed } of structuredClone(records)) {
    c.content.prints[printId] = { printId, gameplayId: parsed.gameplayId };
    c.content.definitions[parsed.gameplayId] = parsed;
  }
  return c;
}
const play = (s: MatchState, id: string) => act(s, { kind: "play", card: ref(s, id) });
const invoke = (s: MatchState, slot: string, target = 0) =>
  act(s, { kind: "ability", slot, target });
const legal = (s: MatchState, slot: string) =>
  actions(s).some((a) =>
    a.kind === "ability" ? a.slot === slot : a.kind === "attack" && a.attack === slot,
  );
const selected = (s: MatchState, ...prints: string[]) => {
  const p = currentPrompt(s);
  const cards: string[] = [];
  for (const id of prints) {
    const candidate = p.candidates?.find(
      (c) => c.print === id && p.options.includes(c.searchRef) && !cards.includes(c.searchRef),
    );
    if (!candidate) throw Error("missing legal pick " + id);
    cards.push(candidate.searchRef);
  }
  return answer(s, { kind: "select_cards", cards });
};
const attached = (s: MatchState, seat: "A" | "B", i = 0) =>
  (i === 0 ? s.players[seat].active! : s.players[seat].bench[i - 1]!).attachments.map(
    (a) => s.instances[a.card]!.printId,
  );

test("both Sneasel prints have distinct identity, attribute and executable attack", () => {
  const c = fixture(["cn:7425", "cn:1"], ["cn:6853", "cn:1"], [true]);
  const water = lookup(c.content, "cn:7425"),
    dark = lookup(c.content, "cn:3435");
  expect(water).toMatchObject({
    category: "pokemon",
    name: "狃拉",
    attribute: 3,
    attacks: [{ id: "E3187" }],
  });
  expect(dark).toMatchObject({
    category: "pokemon",
    name: "狃拉",
    attribute: 7,
    attacks: [{ id: "D0422", damage: 30 }],
  });
  expect(water.gameplayId).not.toBe(dark.gameplayId);
  let s = attach(opening(c), "cn:1");
  s = pass(attach(pass(s), "cn:1"));
  const mid = cold(attack(s, "E3187"));
  expect(currentPrompt(mid)).toMatchObject({
    kind: "select_cards",
    filterDesc: "discard_opponent_energy",
    min: 1,
    max: 1,
  });
  expect(readMatch(mid, { role: "player", seat: "B" }, DEFAULT_RULE_SCRIPTS)).toMatchObject({
    prompt: null,
  });
  s = cold(selected(mid, "cn:1"));
  expect(attached(s, "B")).toEqual([]);
  expect(s.players.B.discard.map((id) => s.instances[id]!.printId)).toContain("cn:1");
  const c2 = fixture(["cn:7425", "cn:1"], ["cn:6853", "cn:1"], [false]);
  let tails = attach(opening(c2), "cn:1");
  tails = pass(attach(pass(tails), "cn:1"));
  tails = cold(attack(tails, "E3187"));
  expect(attached(tails, "B")).toEqual(["cn:1"]);
});
test("Zapdos V counts opposing Pokémon V and discards actual special Energy before D1", () => {
  const c = fixture(["cn:6859", "cn:6"], ["cn:6853", "cn:7450", "cn:5745", "cn:30001", "cn:1"]);
  let s = attach(opening(c, [], [1, 2]), "cn:6");
  s = pass(attach(pass(s), "cn:30001"));
  expect(legal(s, "E0553")).toBe(true);
  const mid = cold(attack(s, "E0553"));
  expect(mid.window).toBe("A4");
  expect(currentPrompt(mid)).toMatchObject({ filterDesc: "discard_opponent_energy" });
  expect(active(mid, "B").damageCounters).toBe(0);
  s = cold(selected(mid, "cn:30001"));
  expect(attached(s, "B")).toEqual([]);
  expect(active(s, "B").damageCounters).toBe(14);
  const discarded = s.events.findLastIndex((e) => e.type === "cardsDiscarded" && e.seat === "B");
  const damage = s.events.findLastIndex((e) => e.type === "damage");
  expect(discarded).toBeLessThan(damage);
  const insufficient = fixture(["cn:6859", "cn:6"], ["cn:6853", "cn:7450"], []);
  const one = cycle(attach(opening(insufficient, [], [1]), "cn:6"));
  expect(legal(one, "E0553")).toBe(false);
});
test("Moltres V attaches basic Darkness from discard, with group limit and no manual usage", () => {
  const c = fixture(
    ["cn:7450", "cn:7450", "cn:30016", "cn:7", "cn:7", "cn:5"],
    ["cn:6853"],
    [],
    [{ kind: "move_hand", destination: "discard", count: "all" }],
  );
  let s = opening(c, [1]);
  expect(legal(s, "F0160")).toBe(false);
  s = use(s);
  expect(legal(s, "F0160")).toBe(true);
  const mid = cold(invoke(s, "F0160", 1));
  expect(currentPrompt(mid).options).toHaveLength(2);
  expect(
    advanceMatch(mid, command(mid, "A", { kind: "select_cards", cards: [] }), DEFAULT_RULE_SCRIPTS)
      .status,
  ).toBe("rejected");
  s = cold(selected(mid, "cn:7"));
  expect(attached(s, "A", 1)).toEqual(["cn:7"]);
  expect(s.players.A.attached).toBe(false);
  expect(legal(s, "F0160")).toBe(false);
});
test("baby Moltres triggers only on hand-to-bench and may select zero or up to two basic Darkness", () => {
  const c = fixture(["cn:209", "cn:7672", "cn:7", "cn:7", "cn:5"], ["cn:6853"]);
  let s = opening(c);
  let mid = cold(play(s, "cn:7672"));
  expect(currentPrompt(mid)).toMatchObject({
    kind: "select_cards",
    min: 0,
    max: 2,
    allowZero: true,
  });
  expect(currentPrompt(mid).options).toHaveLength(2);
  s = cold(selected(mid, "cn:7", "cn:7"));
  expect(attached(s, "A", 1)).toEqual(["cn:7", "cn:7"]);
  expect(s.players.A.attached).toBe(false);
  mid = play(opening(c), "cn:7672");
  expect(attached(cold(selected(mid)), "A", 1)).toEqual([]);
  expect(opening(c, [1]).next.type).toBe("action");
});
test("Underworld Door attaches exactly one basic Psychic to a Psychic bench entity, then draws", () => {
  const c = fixture(
    ["cn:6853", "cn:6853", "cn:7450", "cn:6854", "cn:5", "cn:7", "cn:30002"],
    ["cn:6853"],
  );
  let s = cycle(opening(c, [1, 2]));
  s = evolve(s, "cn:6854");
  expect(legal(s, "F0122")).toBe(true);
  let mid = cold(invoke(s, "F0122"));
  expect(currentPrompt(mid).options).toHaveLength(1);
  expect(readMatch(mid, { role: "spectator" }, DEFAULT_RULE_SCRIPTS)).toMatchObject({
    prompt: null,
  });
  expect(
    advanceMatch(mid, command(mid, "A", { kind: "select_cards", cards: [] }), DEFAULT_RULE_SCRIPTS)
      .status,
  ).toBe("rejected");
  mid = cold(selected(mid, "cn:5"));
  expect(currentPrompt(mid)).toMatchObject({ kind: "select_target", reason: "attach_energy" });
  expect(currentPrompt(mid).options).toHaveLength(1);
  expect(String(currentPrompt(mid).options[0])).toMatch(/-1$/);
  const handCount = mid.players.A.hand.length;
  s = cold(answer(mid, { kind: "select_target", target: String(currentPrompt(mid).options[0]) }));
  expect(attached(s, "A", 1)).toEqual(["cn:5"]);
  expect(s.players.A.hand.length).toBe(handCount + 1);
  expect(s.players.A.attached).toBe(false);
  expect(legal(s, "F0122")).toBe(false);
});
test("Marshadow can remove Stadium and itself only from Bench, without an extra prize", () => {
  const c = fixture(["cn:209", "cn:3429", "cn:31040"], ["cn:6853"]);
  let s = opening(c, [1]);
  expect(legal(s, "F0839")).toBe(false);
  s = stadium(s, "cn:31040");
  expect(legal(s, "F0839")).toBe(true);
  s = cold(invoke(s, "F0839", 1));
  expect(s.stadium).toBeNull();
  expect(s.players.A.bench).toHaveLength(0);
  expect(s.players.A.discard.map((id) => s.instances[id]!.printId)).toEqual([
    "cn:31040",
    "cn:3429",
  ]);
  expect(s.players.A.prizes.filter((p) => p.card)).toHaveLength(6);
});
test("Shadow Rider V locks special hand attachment and stadium play for only opposing next turn", () => {
  const c = fixture(["cn:6853", "cn:5"], ["cn:7450", "cn:31040", "cn:30001", "cn:7"]);
  let s = cycle(attach(opening(c), "cn:5"));
  s = cold(attack(s, "E0675"));
  expect(s.current).toBe("B");
  expect(actions(s).some((a) => a.kind === "attach" && a.card === ref(s, "cn:30001"))).toBe(false);
  expect(actions(s).some((a) => a.kind === "stadium")).toBe(false);
  expect(actions(s).some((a) => a.kind === "attach" && a.card === ref(s, "cn:7"))).toBe(true);
  s = cycle(s);
  expect(actions(s).some((a) => a.kind === "attach" && a.card === ref(s, "cn:30001"))).toBe(true);
  expect(actions(s).some((a) => a.kind === "stadium")).toBe(true);
});

test("Guzzlord mills one opponent card; Red Banquet gives an extra prize against a non-Basic VMAX", () => {
  const millConfig = fixture(["cn:3117", "cn:7"], ["cn:6853"]);
  const millBefore = cycle(attach(opening(millConfig), "cn:7"));
  const first = millBefore.players.B.deck[0]!;
  const milled = cold(attack(millBefore, "E3288"));
  expect(milled.players.B.discard).toContain(first);
  const c = fixture(["cn:3117", "cn:7", "cn:7", "cn:30001"], ["cn:6853", "cn:6854", "cn:7450"]);
  let s = cycle(attach(opening(c, [], [2]), "cn:7"));
  s = attach(s, "cn:7");
  s = pass(s);
  s = pass(evolve(s, "cn:6854"));
  s = attach(s, "cn:30001");
  s = cold(attack(s, "E4201"));
  expect(active(s, "B").damageCounters).toBe(24);
  s = cold(attack(pass(s), "E4201"));
  expect(s.players.B.active).toBeNull();
  expect(s.pendingPrizes.filter((p) => p.seat === "A")).toHaveLength(4);
});
test("Astral Barrage places exactly five counters each on two selected targets without Weakness/Resistance", () => {
  const c = fixture(["cn:6853", "cn:5", "cn:30001"], ["cn:7450", "cn:6853", "cn:5745"]);
  let s = cycle(attach(opening(c, [], [1, 2]), "cn:5"));
  s = attach(s, "cn:30001");
  let mid = cold(attack(s, "E0671"));
  expect(currentPrompt(mid)).toMatchObject({
    kind: "allocate_counters",
    total: 10,
    maxPerTarget: 5,
    fixedPerTarget: 5,
  });
  expect(
    advanceMatch(
      mid,
      command(mid, "A", { kind: "allocate_counters", allocations: [3, 3, 4] }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
  s = cold(answer(mid, { kind: "allocate_counters", allocations: [5, 0, 5] }));
  expect([active(s, "B"), ...s.players.B.bench].map((e) => e.damageCounters)).toEqual([5, 0, 5]);
  const lone = fixture(["cn:6853", "cn:5", "cn:30001"], ["cn:7450"]);
  mid = attack(attach(cycle(attach(opening(lone), "cn:5")), "cn:30001"), "E0671");
  expect(currentPrompt(mid)).toMatchObject({ total: 5, fixedPerTarget: 5 });
  s = cold(answer(mid, { kind: "allocate_counters", allocations: [5] }));
  expect(active(s, "B").damageCounters).toBe(5);
});
test("Moltres V attack applies recoil without weakness to itself", () => {
  const c = fixture(["cn:7450", "cn:7", "cn:7", "cn:1"], ["cn:7450"]);
  let s = cycle(attach(opening(c), "cn:7"));
  s = cycle(attach(s, "cn:7"));
  s = cold(attack(attach(s, "cn:1"), "E0472"));
  expect(active(s, "A").damageCounters).toBe(3);
  expect(active(s, "B").damageCounters).toBe(19);
});
test("Crobat V optional Dark Asset draws to six; opening placement never triggers", () => {
  const c = fixture(["cn:209", "cn:5745", "cn:1"], ["cn:6853"]);
  let s = attach(opening(c), "cn:1");
  const mid = cold(play(s, "cn:5745"));
  expect(currentPrompt(mid)).toMatchObject({ kind: "choose_option" });
  s = cold(answer(mid, { kind: "choose_option", option: 1 }));
  expect(s.players.A.hand.length).toBe(6);
  const decline = cold(answer(mid, { kind: "choose_option", option: 0 }));
  expect(decline.players.A.hand.length).toBeLessThan(6);
  expect(opening(c, [1]).next.type).toBe("action");
});
test("Shadow Rider VMAX counts all effective Psychic units on both own active and bench while leaving other attributes out", () => {
  const c = fixture(
    ["cn:6853", "cn:6853", "cn:6854", "cn:5", "cn:5", "cn:5", "cn:30001"],
    ["cn:7450"],
  );
  let s = cycle(attach(opening(c, [1]), "cn:5"));
  s = evolve(s, "cn:6854");
  s = cold(invoke(s, "F0122"));
  s = selected(s, "cn:5");
  s = answer(s, { kind: "select_target", target: String(currentPrompt(s).options[0]) });
  s = attach(s, "cn:30001");
  const mid = cold(attack(s, "E0469"));
  expect(active(mid, "B").damageCounters).toBe(7);
});

test("baby Moltres uses actually collected opponent Prize count, and Marshadow recognizes Ultra Beasts only", () => {
  const c = fixture(["cn:209", "cn:7672", "cn:7", "cn:7", "cn:1"], ["cn:31030"]);
  let s = selected(play(opening(c), "cn:7672"), "cn:7", "cn:7");
  s = attach(s, "cn:1", 1);
  s = attack(pass(s), "lethal");
  s = answer(s, { kind: "prize", slots: [0] });
  s = answer(s, { kind: "promote", bench: 0 });
  s = cold(attack(s, "E0642"));
  expect(active(s, "B").damageCounters).toBe(7);
  const f = fixture(["cn:3429", "cn:1"], ["cn:3117"]);
  s = cold(attack(cycle(attach(opening(f), "cn:1")), "E4274"));
  expect(active(s, "B").damageCounters).toBe(5);
  const normal = fixture(["cn:3429", "cn:1"], ["cn:7450"]);
  s = cold(attack(cycle(attach(opening(normal), "cn:1")), "E4274"));
  expect(active(s, "B").damageCounters).toBe(1);
});

test("Underworld Door may attach even when deck is empty but still rejects no basic Psychic / no Psychic Bench", () => {
  const c = fixture(
    ["cn:6853", "cn:6853", "cn:6854", "cn:5", "cn:30016"],
    ["cn:7450"],
    [],
    [{ kind: "draw_cards", count: 45 }],
  );
  let s = cycle(opening(c, [1]));
  s = evolve(s, "cn:6854");
  s = use(s);
  expect(s.players.A.deck).toHaveLength(0);
  expect(legal(s, "F0122")).toBe(true);
  s = selected(invoke(s, "F0122"), "cn:5");
  const handCount = s.players.A.hand.length;
  s = cold(answer(s, { kind: "select_target", target: String(currentPrompt(s).options[0]) }));
  expect(s.players.A.hand.length).toBe(handCount - 1);
  expect(attached(s, "A", 1)).toEqual(["cn:5"]);
  const noEnergy = fixture(["cn:6853", "cn:6853", "cn:6854", "cn:30002"], ["cn:7450"]);
  expect(legal(evolve(cycle(opening(noEnergy, [1])), "cn:6854"), "F0122")).toBe(false);
  const noBench = fixture(["cn:6853", "cn:7450", "cn:6854", "cn:5"], ["cn:7450"]);
  expect(legal(evolve(cycle(opening(noBench, [1])), "cn:6854"), "F0122")).toBe(false);
});

test("Zapdos V recognizes the evolved VMAX tag without removing a Fighting requirement", () => {
  const c = fixture(["cn:6859", "cn:6"], ["cn:6853", "cn:6854", "cn:7450", "cn:5745"]);
  let s = cycle(attach(opening(c, [], [2, 3]), "cn:6"));
  s = pass(s);
  s = pass(evolve(s, "cn:6854"));
  expect(legal(s, "E0553")).toBe(true);
  const noFighting = fixture(["cn:6859", "cn:1"], ["cn:6853", "cn:7450", "cn:5745"]);
  expect(legal(cycle(attach(opening(noFighting, [], [1, 2]), "cn:1")), "E0553")).toBe(false);
});

test("Dark Sneasel deals its own fixed 30 and Zacian V may Roar on turn one, ending the turn", () => {
  const c = fixture(["cn:3435", "cn:7", "cn:1"], ["cn:7450"]);
  const hit = cold(attack(attach(cycle(attach(opening(c), "cn:7")), "cn:1"), "D0422"));
  expect(active(hit, "B").damageCounters).toBe(3);
  const z = fixture(["cn:7318"], ["cn:7450"], [Array.from({ length: 45 }, (_, i) => i)]);
  z.decks.A[14] = "cn:5";
  let s = opening(z);
  s = selected(invoke(s, "F0617"), "cn:5");
  s = cold(answer(s, { kind: "select_target", target: String(currentPrompt(s).options[0]) }));
  expect(s.current).toBe("B");
  expect(attached(s, "A")).toEqual(["cn:5"]);
  expect(s.players.A.attached).toBe(false);
});

test("Horror House prevents Underworld Door hand-energy attachment but preserves field/discard abilities and retreat; Dark Moon permits Underworld Door", () => {
  function prepare(lock: "horror" | "trainer") {
    const c = fixture(
      ["cn:209", "cn:6853", "cn:7450", "cn:3429", "cn:6854", "cn:31040", "cn:30016"],
      [lock === "horror" ? "cn:2753" : "cn:1748", lock === "horror" ? "cn:5" : "cn:1"],
      [],
      [{ kind: "behavior", id: "mill.deck", params: { side: "self", count: 1 } }],
    );
    c.decks.A[13] = "cn:1";
    c.decks.A[14] = "cn:7";
    c.decks.A[15] = "cn:5";
    let s = opening(c, [1, 2, 3]);
    s = attach(s, "cn:1");
    s = stadium(s, "cn:31040");
    s = use(s);
    s = pass(attach(pass(s), lock === "horror" ? "cn:5" : "cn:1"));
    s = evolve(s, "cn:6854", 1);
    expect(legal(s, "F0122")).toBe(true);
    s = cold(attack(pass(s), lock === "horror" ? "E1418" : "E0849"));
    expect(s.current).toBe("A");
    return s;
  }
  let horror = prepare("horror");
  expect(legal(horror, "F0122")).toBe(false);
  expect(legal(horror, "F0160")).toBe(true);
  expect(legal(horror, "F0839")).toBe(true);
  expect(actions(horror).some((a) => a.kind === "retreat")).toBe(true);
  horror = cold(selected(invoke(horror, "F0160", 2), "cn:7"));
  expect(attached(horror, "A", 2)).toEqual(["cn:7"]);
  horror = cold(invoke(horror, "F0839", 3));
  expect(horror.stadium).toBeNull();
  let moon = prepare("trainer");
  expect(legal(moon, "F0122")).toBe(true);
  moon = selected(invoke(moon, "F0122", 1), "cn:5");
  moon = cold(
    answer(moon, { kind: "select_target", target: String(currentPrompt(moon).options[0]) }),
  );
  expect(attached(moon, "A", 1)).toEqual(["cn:5"]);
});

test("Dark Asset's named group is consumed only when the first trigger is accepted", () => {
  const c = fixture(["cn:209", "cn:5745", "cn:5745", "cn:1"], ["cn:7450"]);
  const before = attach(opening(c), "cn:1");
  const first = play(before, "cn:5745");
  let s = cold(answer(first, { kind: "choose_option", option: 1 }));
  s = cold(play(s, "cn:5745"));
  expect(s.next).toMatchObject({ type: "action", seat: "A" });
  expect(s.players.A.hand.length).toBe(5);
  const declined = cold(answer(first, { kind: "choose_option", option: 0 }));
  const retry = cold(play(declined, "cn:5745"));
  expect(currentPrompt(retry).kind).toBe("choose_option");
  s = cold(answer(retry, { kind: "choose_option", option: 1 }));
  expect(s.players.A.hand.length).toBe(6);
});
