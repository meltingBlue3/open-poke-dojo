import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import {
  advanceMatch,
  lookup,
  readMatch,
  type CardDefinition,
  type MatchState,
  type MatchConfig,
} from "@open-poke-dojo/engine";
import { command, currentPrompt, opening, permutation } from "../src/index.js";
import { act, actions, answer, cold, config, cycle, pass, ref, stadium, use } from "./scenarios.js";

const trainers = [
  "GC-001737",
  "GC-001740",
  "GC-001742",
  "GC-001745",
  "GC-001746",
  "GC-001756",
  "GC-001774",
];
function setup(a: number[], tail: number[] = [], tape: number[] = [], b = [209]) {
  const c = config(
    a,
    b,
    tape.map((n) => permutation().slice(0, n)),
  );
  c.rules.granular = false;
  for (const id of trainers) {
    const card = JSON.parse(
      readFileSync(
        new URL("../../../content/source/cards/" + id + ".json", import.meta.url),
        "utf8",
      ),
    ) as { prints: { printId: number }[]; revisions: { definition: CardDefinition }[] };
    const d = card.revisions[0]!.definition;
    c.content.definitions[d.gameplayId] = d;
    for (const { printId } of card.prints)
      c.content.prints[printId] = { printId, gameplayId: d.gameplayId };
  }
  c.decks.A.splice(18, tail.length, ...tail);
  return c;
}
const prints = (s: MatchState, cards: string[]) => cards.map((id) => s.instances[id]!.printId);
const choice = (s: MatchState, option: number) => answer(s, { kind: "choose_option", option });
const select = (s: MatchState, ...refs: string[]) =>
  answer(s, { kind: "select_cards", cards: refs });
const target = (s: MatchState, index = 0) =>
  answer(s, { kind: "select_target", target: String(currentPrompt(s).options[index]) });
const searchRef = (s: MatchState, id: number) =>
  currentPrompt(s).candidates!.find(
    (c) => c.print === id && currentPrompt(s).options.includes(c.searchRef),
  )!.searchRef;
const legal = (s: MatchState, id: number) =>
  actions(s).some((x) => x.kind === "trainer" && x.cards.includes(ref(s, id)));
const reject = (s: MatchState, cards: string[]) =>
  expect(
    advanceMatch(s, command(s, s.current, { kind: "select_cards", cards }), DEFAULT_RULE_SCRIPTS)
      .status,
  ).toBe("rejected");

it("Pokémon Communication reveals and returns a Pokémon, then offers it in a private search; cannot use without one", () => {
  const c = setup([209, 1850, 9100], [9101], [46]);
  let s = opening(c);
  s = cold(use(s, 1850));
  expect(currentPrompt(s).filterDesc).toBe("return_pokemon_cost");
  expect(currentPrompt(s).options).toHaveLength(1);
  reject(s, []);
  s = cold(select(s, String(currentPrompt(s).options[0])));
  expect(currentPrompt(s).zone).toBe("deck");
  expect(searchRef(s, 9100)).toBeTruthy();
  s = cold(select(s, searchRef(s, 9101)));
  expect(prints(s, s.players.A.hand)).toContain(9101);
  expect(prints(s, s.players.A.deck)).toContain(9100);
  expect(prints(s, s.players.A.discard)).toContain(1850);
  expect(s.events.filter((e) => e.type === "cardsRevealed")).toHaveLength(2);
  expect(legal(opening(setup([209, 1850])), 1850)).toBe(false);
});

it("Tag Call includes only explicitly tagged Pokémon and Supporters; zero selection leaves hidden content private", () => {
  const make = (tail: number[]): MatchConfig => {
    const c = setup([209, 3176], tail, [46, 44]);
    lookup(c.content, 9100).ruleTags = ["GX", "tag_team"];
    lookup(c.content, 9101).ruleTags = ["GX"];
    return c;
  };
  let s = use(opening(make([9100, 9101, 1891])), 3176);
  expect(
    prints(
      s,
      currentPrompt(s)
        .candidates!.filter((c) => currentPrompt(s).options.includes(c.searchRef))
        .map((c) => s.players.A.deck[currentPrompt(s).candidates!.indexOf(c)]!),
    ),
  ).toEqual([9100, 1891]);
  const none = use(opening(make([9101, 9101, 9101])), 3176);
  for (const role of [
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const) {
    expect(readMatch(s, role, DEFAULT_RULE_SCRIPTS)).toEqual(
      readMatch(none, role, DEFAULT_RULE_SCRIPTS),
    );
    expect(readMatch(select(s), role, DEFAULT_RULE_SCRIPTS)).toEqual(
      readMatch(select(none), role, DEFAULT_RULE_SCRIPTS),
    );
  }
  s = use(opening(make([9100, 9101, 1891])), 3176);
  // Supply the shuffle of 44 cards for a different resolved path.
  // A scripted tape must match the exact chosen path, so use a separate opening.
  const c = make([9100, 9101, 1891]);
  c.random = {
    version: "scripted-tape-v1",
    tape: [true, permutation(), permutation(), permutation().slice(0, 44)],
  };
  s = use(opening(c), 3176);
  s = cold(select(s, searchRef(s, 9100), searchRef(s, 1891)));
  expect(prints(s, s.players.A.hand)).toEqual(expect.arrayContaining([9100, 1891]));
});

it("Viridian Forest charges one hand card per player per turn and persists on the field", () => {
  const c = setup([209, 1926], [], [46, 45], [209, 1, 1]);
  let s = stadium(opening(c), 1926);
  const action = { kind: "use_stadium" } as const;
  s = act(s, action);
  expect(currentPrompt(s).exact).toBe(1);
  reject(s, []);
  s = cold(select(s, String(currentPrompt(s).options[0])));
  s = cold(select(s));
  expect(actions(s)).not.toContainEqual(action);
  expect(s.stadium).not.toBeNull();
  s = act(pass(s), action);
  s = select(s, String(currentPrompt(s).options[0]));
  s = cold(select(s, searchRef(s, 1)));
  expect(s.players.B.stadiumUsed).toBe(true);
  expect(s.players.A.discard).toHaveLength(1);
  expect(s.players.B.discard).toHaveLength(1);
  expect(actions(pass(s))).toContainEqual(action);
});

it("Red & Green charges the optional two cards BEFORE evolution, restricts timing, and attaches only to the evolved Pokémon", () => {
  const c = setup([31020, 1917, 209], [31021], [42]);
  lookup(c.content, 31021).ruleTags = ["GX"];
  let s = opening(c, [2]);
  expect(legal(s, 1917)).toBe(false);
  s = cycle(s);
  expect(legal(s, 1917)).toBe(true);
  s = cold(use(s, 1917));
  expect(currentPrompt(s)).toMatchObject({
    kind: "choose_option",
    options: [0, 1],
    reason: "additional_discard_cost",
  });
  s = choice(s, 1);
  const cost = currentPrompt(s).options.map(String);
  expect(currentPrompt(s).exact).toBe(2);
  reject(s, [cost[0]!]);
  s = cold(select(s, ...cost.slice(0, 2)));
  expect(currentPrompt(s)).toMatchObject({
    kind: "select_target",
    reason: "evolve_from_deck_target",
    options: [expect.any(String)],
  });
  s = cold(target(s));
  const since = s.progress.activeSince.A;
  const evolutions = s.stats.evolutions;
  s = cold(select(s, searchRef(s, 31021)));
  expect(s.progress.activeSince.A).toBeGreaterThan(since);
  expect(s.players.A.active!.movedToActiveTurn).not.toBe(s.turn);
  expect(s.stats.evolutions).toBe(evolutions + 1);
  const p = currentPrompt(s);
  expect(p.filterDesc).toBe("attach_deck_energy");
  const energy = p.options.slice(0, 2).map(String);
  s = cold(select(s, ...energy));
  expect(currentPrompt(s).options).toHaveLength(1);
  s = cold(target(s));
  expect(
    prints(
      s,
      s.players.A.active!.layers.map((l) => l.card),
    ),
  ).toEqual([31020, 31021]);
  expect(s.players.A.active!.attachments).toHaveLength(2);
  expect(s.players.A.bench[0]!.attachments).toHaveLength(0);
  expect(s.players.A.attached).toBe(false);
  expect(s.players.A.supporterUsed).toBe(true);
});

it("Red & Green decline, and failure to find an evolution after paying, still shuffle without attaching", () => {
  const make = (tail: number[], length: number) => {
    const c = setup([31020, 1917], tail, [length]);
    lookup(c.content, 31021).ruleTags = ["GX"];
    return cycle(opening(c));
  };
  let s = use(make([31021], 44), 1917);
  s = choice(s, 0);
  s = target(s);
  s = cold(select(s, searchRef(s, 31021)));
  expect(s.players.A.active!.attachments).toHaveLength(0);
  s = use(make([], 45), 1917);
  s = choice(s, 1);
  s = select(s, ...currentPrompt(s).options.slice(0, 2).map(String));
  s = target(s);
  expect(currentPrompt(s).options).toEqual([]);
  s = cold(select(s));
  expect(s.players.A.active!.layers).toHaveLength(1);
  expect(s.players.A.active!.attachments).toHaveLength(0);
});

it("Mallow & Lana switches normally, and heals only the outgoing active when two extra cards were paid", () => {
  const c = setup([31020, 1907, 209, 30016]);
  const item = lookup(c.content, 30016);
  if (item.category !== "trainer") throw Error("fixture");
  item.effect = [
    { kind: "select_target", side: "self", zone: "active" },
    { kind: "place_counter", count: 5 },
  ];
  let s = opening(c, [2]);
  s = target(use(s, 30016));
  s = cycle(s);
  const damaged = s.players.A.active!.id;
  s = choice(use(s, 1907), 1);
  s = cold(select(s, ...currentPrompt(s).options.slice(0, 2).map(String)));
  s = cold(target(s));
  expect(s.players.A.bench[0]!.id).toBe(damaged);
  expect(s.players.A.bench[0]!.damageCounters).toBe(0);
  let ordinary = cycle(opening(setup([31020, 1907, 209]), [2]));
  ordinary = use(ordinary, 1907);
  expect(currentPrompt(ordinary).kind).toBe("select_target");
  expect(cold(target(ordinary)).players.A.supporterUsed).toBe(true);
  expect(legal(cycle(opening(setup([31020, 1907]))), 1907)).toBe(false);
});

it("Cynthia & Caitlin can draw with no previous supporter, but cannot recover newly paid cards or itself", () => {
  let s = cycle(opening(setup([209, 1891, 9001])));
  s = cold(use(s, 1891));
  expect(currentPrompt(s).options).toEqual([1]);
  s = choice(s, 1);
  const paid = ref(s, 9001);
  s = cold(select(s, paid));
  expect(s.next.type).toBe("action");
  expect(prints(s, s.players.A.discard)).toEqual([9001, 1891]);
  expect(s.players.A.supporterUsed).toBe(true);
  const c = setup([209, 1891, 9001, 30016, 1907]);
  const item = lookup(c.content, 30016);
  if (item.category !== "trainer") throw Error("fixture");
  item.effect = [{ kind: "pay_discard_cost", count: 1 }];
  s = use(opening(c), 30016);
  s = select(s, ref(s, 9001));
  s = cycle(s);
  s = choice(use(s, 1891), 1);
  s = select(s, ref(s, 1907));
  expect(currentPrompt(s).options).toHaveLength(1);
  expect(searchRef(s, 9001)).toBeTruthy();
  s = cold(select(s, searchRef(s, 9001)));
  expect(prints(s, s.players.A.hand)).toContain(9001);
  expect(prints(s, s.players.A.discard)).toContain(1907);
});

it("Sabrina & Brycen accepts five cards only, searches energy then distinct Pokémon types and does one shuffle", () => {
  const c = setup([209, 3388], [9100, 9101, 9102, 31020], [40]);
  for (const [id, attribute] of [
    [9100, 2],
    [9101, 2],
    [9102, 3],
    [31020, 5],
  ] as const) {
    const card = lookup(c.content, id);
    if (card.category !== "pokemon") throw Error("fixture");
    card.attribute = attribute;
  }
  let s = choice(use(cycle(opening(c)), 3388), 1);
  expect(currentPrompt(s).exact).toBe(5);
  reject(s, currentPrompt(s).options.slice(0, 4).map(String));
  s = cold(select(s, ...currentPrompt(s).options.slice(0, 5).map(String)));
  expect(currentPrompt(s).filterDesc).toBe("basic_energy");
  s = select(s, ...currentPrompt(s).options.slice(0, 2).map(String));
  expect(currentPrompt(s).filterDesc).toBe("distinct_pokemon_types");
  reject(s, [searchRef(s, 9100), searchRef(s, 9101)]);
  s = cold(select(s, searchRef(s, 9100), searchRef(s, 9102), searchRef(s, 31020)));
  expect(prints(s, s.players.A.hand)).toEqual(expect.arrayContaining([9100, 9102, 31020]));
  expect(s.players.A.deckEpoch).toBe(2);
});
