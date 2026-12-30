import { rulesPosition } from "@open-poke-dojo/rules";
import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import { readMatch, queryEffectiveBenchLimit } from "@open-poke-dojo/engine";
import {
  active,
  actions,
  attack,
  attach,
  cycle,
  evolve,
  hosts,
  invoke,
  outside,
  pass,
  prints,
  prompt,
  reject,
  select,
} from "./batch-fixture.js";
import { answer, permutation } from "./match.js";
import {
  candy,
  dreepy,
  hollow,
  psychic,
  tera,
  place,
  start,
  stadium,
  verify,
  profile,
} from "./m41-fixture.js";

const pidgey = "cn:14338";
const pidgeotto = "cn:14339";
const pidgeot = "cn:14340";
const search = "F0162";
const gale = "E0491";
const rival = { opening: ["cn:6853", dreepy], bench: [1] };

function printLayers(s: ReturnType<typeof start>, entity = active(s)) {
  return prints(
    s,
    entity.layers.map((layer) => layer.card),
  );
}

test("M4.2 Pidgey, Pidgeotto and Pidgeot ex are admitted with their reviewed evolution line and printed attacks", () => {
  for (const [key, id, hp, stage, retreat, slot, cost, damage] of [
    ["GC-000041", pidgey, 60, "basic", 1, "D1535", [11], 20],
    ["GC-000043", pidgeotto, 90, "stage1", 1, "D0601", [11, 11], 40],
    ["GC-001457", pidgeot, 280, "stage2", 0, gale, [11, 11], 120],
  ] as const) {
    expect(profile.content.prints[id]).toBeDefined();
    const card = profile.content.definitions[key]!;
    expect(card).toMatchObject({
      category: "pokemon",
      stage,
      hp,
      attribute: 11,
      retreat,
      weakness: { attribute: 4, factor: 2 },
      resistance: { attribute: 6, amount: 30 },
      attacks: [{ id: slot, cost, damage }],
    });
  }
  let s = start({ opening: [pidgey, pidgeotto, pidgeot] }, rival);
  expect(actions(s).filter((a) => a.kind === "evolve")).toEqual([]);
  s = evolve(cycle(s), pidgeotto);
  expect(printLayers(s)).toEqual([pidgey, pidgeotto]);
  expect(actions(s).filter((a) => a.kind === "evolve")).toEqual([]);
  s = evolve(cycle(s), pidgeot);
  expect(printLayers(s)).toEqual([pidgey, pidgeotto, pidgeot]);
  expect(hosts(s, search)).toEqual([0]);
  verify(s);
});

test("M4.2 Rare Candy evolves Pidgey directly into Pidgeot ex", () => {
  let s = start({ opening: [pidgey, candy, pidgeot] }, rival);
  expect(actions(s).filter((a) => a.kind === "evolve")).toEqual([]);
  s = evolve(cycle(s), pidgeot, 0, candy);
  expect(printLayers(s)).toEqual([pidgey, pidgeot]);
  expect(prints(s, s.players.A.discard)).toContain(candy);
  expect(hosts(s, search)).toEqual([0]);
  verify(s);
});

function twoBirds(filler = psychic) {
  let s = start(
    {
      opening: [pidgey, pidgey, pidgeotto, pidgeot, pidgeot, candy],
      bench: [1],
      filler,
      draws: [psychic, psychic, psychic, "cn:12656"],
    },
    rival,
    { tape: [permutation(43).reverse(), permutation(41).reverse()] },
  );
  s = evolve(cycle(s), pidgeotto);
  s = evolve(s, pidgeot, 1, candy);
  s = evolve(cycle(s), pidgeot);
  return s;
}

test("M4.2 Quick Search shares a once-per-turn quota across two Pidgeot ex, shuffles and resets next turn", () => {
  let s = twoBirds();
  expect(hosts(s, search)).toEqual([0, 1]);
  const before = s.players.A.deck.slice();
  const epoch = s.players.A.deckEpoch;
  s = invoke(s, search);
  expect(prompt(s)).toMatchObject({
    kind: "select_cards",
    zone: "deck",
    exact: 1,
    allowZero: false,
  });
  reject(s, []);
  s = select(s, psychic);
  expect(hosts(s, search)).toEqual([]);
  expect(s.players.A.deckEpoch).toBe(epoch + 1);
  const remaining = new Set(s.players.A.deck);
  expect(s.players.A.deck).toEqual(before.filter((id) => remaining.has(id)).reverse());
  expect(s.events.filter((e) => e.type === "deckShuffled" && e.seat === "A")).toHaveLength(1);
  s = cycle(s);
  expect(hosts(s, search)).toEqual([0, 1]);
  s = select(invoke(s, search, 1), psychic);
  expect(hosts(s, search)).toEqual([]);
  expect(s.players.A.deckEpoch).toBe(epoch + 2);
  verify(s);
});

test("M4.2 Quick Search candidate and chosen-card identity do not leak to opponent, spectator or public replay", () => {
  const a = invoke(twoBirds(psychic), search);
  const b = invoke(twoBirds("cn:12656"), search);
  expect(prompt(a).candidates).not.toEqual(prompt(b).candidates);
  for (const observer of outside) {
    const projection = readMatch(a, observer, DEFAULT_RULE_SCRIPTS);
    expect(projection).toEqual(readMatch(b, observer, DEFAULT_RULE_SCRIPTS));
    expect(projection).toMatchObject({
      prompt: null,
      promptMeta: null,
      viewing: null,
      players: { A: { hand: null, deck: a.players.A.deck.length } },
    });
    for (const ref of prompt(a).options)
      expect(JSON.stringify(projection)).not.toContain(String(ref));
  }
  const pickedA = select(a, psychic);
  const pickedB = select(b, "cn:12656");
  const alternatePick = select(a, "cn:12656");
  expect(prints(alternatePick, alternatePick.players.A.hand)).toContain("cn:12656");
  expect(prints(pickedA, pickedA.players.A.hand)).not.toEqual(
    prints(pickedB, pickedB.players.A.hand),
  );
  for (const observer of outside) {
    expect(readMatch(pickedA, observer, DEFAULT_RULE_SCRIPTS)).toEqual(
      readMatch(pickedB, observer, DEFAULT_RULE_SCRIPTS),
    );
    expect(readMatch(pickedA, observer, DEFAULT_RULE_SCRIPTS)).toEqual(
      readMatch(alternatePick, observer, DEFAULT_RULE_SCRIPTS),
    );
    expect(readMatch(pickedA, observer, DEFAULT_RULE_SCRIPTS)).toMatchObject({
      prompt: null,
      promptMeta: null,
    });
  }
  expect(pickedA.events.filter((e) => e.type === "cardsRevealed")).toEqual([]);
  verify(pickedA);
  verify(pickedB);
  verify(alternatePick);
});

function charged(withStadium: boolean) {
  let s = start(
    { opening: [pidgey, pidgeot, candy, psychic, psychic, ...(withStadium ? [hollow] : [])] },
    rival,
  );
  if (withStadium) s = stadium(s, hollow);
  s = attach(s, psychic);
  s = evolve(cycle(s), pidgeot, 0, candy);
  return attach(s, psychic);
}

test.each([0, 1])(
  "M4.2 Blustery Wind damages for 120 and honors Stadium removal option %i",
  (option) => {
    let s = attack(charged(true), gale);
    expect(prompt(s)).toMatchObject({ kind: "choose_option", reason: "optional_stadium_discard" });
    expect(active(s, "B").damageCounters).toBe(12);
    s = answer(s, "A", { kind: "choose_option", option });
    if (option) {
      expect(s.stadium).toBeNull();
      expect(prints(s, s.players.A.discard)).toContain(hollow);
    } else {
      expect(s.stadium).not.toBeNull();
    }
    verify(s);
  },
);

test("M4.2 Blustery Wind with no Stadium needs no optional decision", () => {
  const s = attack(charged(false), gale);
  expect(active(s, "B").damageCounters).toBe(12);
  expect(s.current).toBe("B");
  expect(readMatch(s, { role: "player", seat: "A" }, DEFAULT_RULE_SCRIPTS)).toMatchObject({
    prompt: null,
  });
  verify(s);
});

test("M4.2 Blustery Wind removing Area Zero Underdepths triggers expanded-board overflow", () => {
  const basics = ["cn:17471", "cn:17537", "cn:19959", "cn:16223", "cn:10415"];
  let s = start(
    { opening: [pidgey, pidgeot, candy, psychic, psychic] },
    {
      opening: [dreepy, ...basics, hollow],
      bench: [1, 2, 3, 4, 5],
      draws: [candy, tera, ...basics.slice(0, 3)],
    },
  );
  s = attach(s, psychic);
  s = stadium(pass(s), hollow);
  s = evolve(pass(s), pidgeot, 0, candy);
  s = attach(s, psychic);
  s = evolve(pass(s), tera, 0, candy);
  expect(queryEffectiveBenchLimit(rulesPosition(s), "B")).toBe(8);
  for (const basic of basics.slice(0, 3)) s = place(cycle(s), basic);
  expect(s.players.B.bench).toHaveLength(8);
  s = attack(pass(s), gale);
  expect(prompt(s)).toMatchObject({ kind: "choose_option", reason: "optional_stadium_discard" });
  s = answer(s, "A", { kind: "choose_option", option: 1 });
  expect(s.stadium).toBeNull();
  expect(prompt(s, "B")).toMatchObject({ kind: "overflow", exact: 3 });
  s = answer(s, "B", { kind: "overflow", indices: [5, 6, 7] });
  expect(s.players.B.bench).toHaveLength(5);
  expect(queryEffectiveBenchLimit(rulesPosition(s), "B")).toBe(5);
  expect(prints(s, s.players.B.discard)).toContain(hollow);
  verify(s);
});
