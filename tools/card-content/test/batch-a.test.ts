import { rulesPosition } from "@open-poke-dojo/rules";
import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import {
  energyUnits,
  handRefs,
  legalActions,
  lookup,
  readMatch,
  validateDeck,
  type MatchState as S,
} from "@open-poke-dojo/engine";
import { act, answer, hand, permutation } from "./match.js";
import {
  deck,
  resume,
  pass,
  cycle,
  attach,
  can,
  play,
  prints,
  prompt,
  select,
  reject,
  target,
  outside,
} from "./batch-fixture.js";
import {
  basic,
  batch,
  box,
  first,
  large,
  pool,
  rules,
  second,
  special,
  stadium,
  start,
  tool,
} from "./batch-a-fixture.js";

test("Batch A contains exactly the requested twenty-eight prints under nineteen identities", () => {
  expect(batch.format).toBe("standard");
  expect(batch.presets).toEqual([]);
  const ids = [
    "cn:629",
    "cn:964",
    "cn:9432",
    "cn:11190",
    "cn:12103",
    "cn:12354",
    "cn:12920",
    "cn:13312",
    "cn:13610",
    "cn:16126",
    "cn:16129",
    "cn:16424",
    "cn:16941",
    "cn:16992",
    "cn:17553",
    "cn:17797",
    "cn:20713",
    "cn:20715",
    "cn:20721",
    "cn:20727",
    "cn:20728",
    "cn:21837",
    "cn:21846",
    "cn:21850",
    "cn:21851",
    "cn:22156",
    "cn:22167",
    "cn:23329",
  ];
  expect(Object.keys(batch.profiles.standard!.catalog)).toEqual(ids);
  const cards = Object.values(batch.profiles.standard!.content.definitions);
  expect(cards.filter((d) => d.category === "energy")).toHaveLength(3);
  expect(cards.filter((d) => d.category === "trainer" && d.subtype === "item")).toHaveLength(10);
  expect(cards.filter((d) => d.category === "trainer" && d.subtype === "supporter")).toHaveLength(
    6,
  );
  for (const [identity, prints] of [
    ["Y89", ["cn:629", "cn:12920"]],
    ["Y151", ["cn:964", "cn:11190", "cn:13610"]],
    ["Y1294", ["cn:13312", "cn:16992", "cn:22167"]],
    ["Y1214", ["cn:12103", "cn:20728"]],
    ["Y461", ["cn:16129", "cn:21850"]],
    ["Y147", ["cn:16941", "cn:22156"]],
    ["Y1472", ["cn:17797", "cn:20721"]],
  ] as const) {
    for (const id of prints)
      expect(lookup(batch.profiles.standard!.content, id)).toBe(
        batch.profiles.standard!.content.definitions[identity],
      );
  }
  expect(lookup(batch.profiles.standard!.content, "cn:9432")).toMatchObject({
    gameplayId: "Y487",
    definitionId: "T0005",
  });
  expect(lookup(batch.profiles.standard!.content, "cn:629").definitionId).toBe("T0296.1");
  expect(lookup(batch.profiles.standard!.content, "cn:964").definitionId).toBe("T0297.1");
  expect(batch.profiles.standard!.catalog["cn:20713"]?.ruleTags).toContain("ancient");
  expect(batch.profiles.standard!.catalog["cn:20727"]?.ruleTags).toContain("future");
});

function revealed(s: S, expected: string[]) {
  for (const o of outside) {
    const v = readMatch(s, o, DEFAULT_RULE_SCRIPTS);
    if (!("events" in v)) throw Error("unexpected verifier");
    expect(v.players.A.hand).toBeNull();
    expect(v.events.filter((e) => e.type === "cardsRevealed")).toEqual(
      expected.length ? [{ type: "cardsRevealed", seat: "A", prints: expected }] : [],
    );
  }
}

test.each([
  ["cn:16129", 5],
  ["cn:21850", 5],
  ["cn:16126", 2],
  ["cn:21851", 7],
] as const)(
  "basic energy %s supplies one typed unit and consumes the turn attachment",
  (id, attribute) => {
    const s = resume(attach(start([basic, id, "cn:16129"]), id));
    expect(energyUnits(rulesPosition(s), s.players.A.active!)).toEqual([[attribute]]);
    expect(legalActions(s, "A", DEFAULT_RULE_SCRIPTS).some((a) => a.kind === "attach")).toBe(false);
    expect(
      validateDeck([basic, ...Array<string>(59).fill(id)], pool.profiles.standard!.content, rules),
    ).toBe(true);
  },
);

test("copy limits span reprints, and Secret Box is an ACE SPEC", () => {
  for (const copies of [
    ["cn:964", "cn:964", "cn:11190", "cn:13610", "cn:13610"],
    ["cn:13312", "cn:16992", "cn:22167", "cn:22167", "cn:22167"],
    ["cn:17553", "cn:17553"],
  ]) {
    expect(
      validateDeck(deck([basic, ...copies.slice(1)]), pool.profiles.standard!.content, rules),
    ).toBe(true);
    expect(validateDeck(deck([basic, ...copies]), pool.profiles.standard!.content, rules)).toBe(
      false,
    );
  }
});

test.each(["cn:964", "cn:11190", "cn:13610", "cn:20713", "cn:17553"])(
  "cost cannot include source, use fewer cards, or run twice for %s",
  (id) => {
    const cost = id === "cn:17553" ? 3 : id === "cn:20713" ? 1 : 2;
    const handLimit = start([basic, basic, basic, basic, large, large, id], {
      benchA: cost === 3 ? [1, 2, 3, 4] : [1, 2, 3, 4, 5],
    });
    const short = cost === 1 ? attach(handLimit, "cn:16129") : handLimit;
    expect(short.players.A.hand).toHaveLength(cost);
    expect(can(short, id)).toBe(false);
    const s = resume(
      play(
        start([basic, id, "cn:16126", "cn:16129", "cn:21851"], {
          tail: [second, special, "cn:9432"],
        }),
        id,
      ),
    );
    const p = prompt(s);
    expect(p).toMatchObject({ zone: "hand", exact: cost });
    expect(p.options).not.toContain(hand(s, "A", id));
    reject(s, p.options.slice(0, cost - 1).map(String));
    reject(s, [hand(s, "A", id), ...p.options.slice(0, cost - 1).map(String)]);
    const paid = resume(select(s, ...["cn:16126", "cn:16129", "cn:21851"].slice(0, cost)));
    expect(prints(paid, paid.players.A.discard)).toEqual(
      ["cn:16126", "cn:16129", "cn:21851"].slice(0, cost),
    );
    expect(prompt(paid)).toMatchObject({ zone: "deck", min: 0 });
    expect(paid.staging).toHaveLength(1);
    reject(paid, p.options.slice(0, 1).map(String));
  },
);

test.each([
  { id: "cn:964", paid: 2, picks: [second] },
  { id: "cn:20713", paid: 1, picks: ["cn:16126", "cn:21851"] },
  { id: "cn:21837", paid: 0, picks: [first] },
  { id: "cn:17553", paid: 3, picks: ["cn:20715", tool, "cn:9432", stadium] },
  { id: "cn:12103", paid: 0, picks: ["cn:20715", tool] },
  { id: "cn:20728", paid: 0, picks: [tool] },
  { id: "cn:23329", paid: 0, picks: [second, special] },
])(
  "search $id resolves a single reveal and shuffle across all chosen categories",
  ({ id, paid, picks }) => {
    const supporter = batch.profiles.standard!.catalog[id]!.subtype === "supporter";
    const tail = [
      first,
      second,
      basic,
      box,
      "cn:16126",
      "cn:21851",
      special,
      "cn:20715",
      "cn:20715",
      tool,
      "cn:9432",
      stadium,
    ];
    let s = start([basic, id], {
      tail,
      tape: [permutation(46 - Number(supporter) - picks.length)],
    });
    if (supporter) {
      expect(can(s, id)).toBe(false);
      s = cycle(s);
    }
    s = play(s, id);
    if (paid) s = select(s, ...Array<string>(paid).fill("cn:16129"));
    s = resume(s);
    for (const o of outside) {
      expect(readMatch(s, o, DEFAULT_RULE_SCRIPTS)).toMatchObject({
        prompt: null,
        players: { A: { hand: null } },
      });
    }
    const p = prompt(s);
    const refs = (id: string) =>
      p.candidates!.filter((c) => c.print === id).map((c) => c.searchRef);
    if (id === "cn:17553" || id === "cn:12103" || id === "cn:20728") reject(s, refs("cn:20715"));
    if (id === "cn:23329") {
      reject(s, [...refs(first), ...refs(second)]);
      reject(s, refs(basic));
    }
    if (id === "cn:964") reject(s, refs("cn:9432"));
    if (id === "cn:20713") reject(s, refs(special));
    if (id === "cn:21837") reject(s, refs(box));
    const done = resume(select(s, ...picks));
    expect(prints(done, done.players.A.hand.slice(-picks.length))).toEqual(picks);
    expect(prints(done, done.players.A.discard)).toEqual([
      ...Array<string>(paid).fill("cn:16129"),
      id,
    ]);
    expect(done.players.A.deckEpoch).toBe(2);
    expect(done.players.A.supporterUsed).toBe(supporter);
    expect(done.staging).toEqual([]);
    revealed(done, picks);
  },
);

test.each(["cn:16424", "cn:20715"])(
  "direct placement %s checks available bench and printed basic status",
  (id) => {
    const picks = id === "cn:16424" ? [basic, box] : [large];
    const full = start([basic, large, large, large, large, basic, id], { benchA: [1, 2, 3, 4, 5] });
    expect(can(full, id)).toBe(false);
    const s = resume(
      play(
        start([basic, id], {
          tail: [basic, large, box, first],
          tape: [permutation(46 - picks.length)],
        }),
        id,
      ),
    );
    const p = prompt(s);
    expect(p.max).toBe(picks.length);
    for (const c of p.candidates!)
      if (c.print === first || (c.print === large && id === "cn:16424")) reject(s, [c.searchRef]);
    const end = resume(select(s, ...picks));
    expect(
      prints(
        end,
        end.players.A.bench.map((e) => e.layers[0]!.card),
      ),
    ).toEqual(picks);
    expect(end.players.A.deckEpoch).toBe(2);
    revealed(end, []);
  },
);

test("a private miss and voluntary zero remain indistinguishable through public replay", () => {
  const before = (last: string) =>
    play(start([basic, "cn:21837"], { tail: [last], tape: [permutation(46)] }), "cn:21837");
  const hit = before(first),
    miss = before(box);
  expect(prompt(hit).options).toHaveLength(1);
  expect(prompt(miss).options).toHaveLength(0);
  const a = resume(select(hit)),
    b = resume(select(miss));
  expect(a.players.A.deckEpoch).toBe(2);
  for (const o of outside) {
    expect(readMatch(hit, o, DEFAULT_RULE_SCRIPTS)).toEqual(
      readMatch(miss, o, DEFAULT_RULE_SCRIPTS),
    );
    expect(readMatch(a, o, DEFAULT_RULE_SCRIPTS)).toEqual(readMatch(b, o, DEFAULT_RULE_SCRIPTS));
  }
});

test.each([
  { id: "cn:17797", picks: [first] },
  { id: "cn:20721", picks: ["cn:16126"] },
  { id: "cn:12354", picks: [first, "cn:16126", "cn:16129"] },
  { id: "cn:12354", picks: ["cn:16129"] },
])("recovery $id reveals only the selected public print(s) $picks", ({ id, picks }) => {
  const rod = id === "cn:12354";
  const orders = [permutation(45), permutation(45)];
  if (rod) orders.push(permutation(45 + picks.length).reverse());
  let s = cycle(
    start([basic, "cn:17553", id, special, first, "cn:16126", "cn:964"], { tape: orders }),
  );
  expect(can(s, id)).toBe(false);
  s = select(select(play(s, "cn:17553"), special, first, "cn:16126"));
  s = select(select(play(s, "cn:964"), "cn:16129", "cn:16129"));
  const promptState = resume(play(s, id));
  const p = prompt(promptState);
  expect(p).toMatchObject({
    zone: "discard",
    filterDesc: rod ? "recover_deck" : "recover_hand",
    min: 1,
    max: rod ? 3 : 1,
  });
  if (promptState.next.type !== "decision") throw Error("expected discard prompt");
  expect(promptState.next.group.prompts[0]?.filterDesc).toBe("any");
  expect(p.options).toHaveLength(4);
  reject(promptState, []);
  reject(promptState, p.options.map(String));
  reject(promptState, [p.candidates!.find((c) => c.print === special)!.searchRef]);
  const end = resume(select(promptState, ...picks));
  const moved = rod
    ? end.players.A.deck.slice(0, picks.length)
    : end.players.A.hand.slice(-picks.length);
  expect(prints(end, moved)).toEqual(rod ? [...picks].reverse() : picks);
  expect(end.players.A.deckEpoch).toBe(rod ? 4 : 3);
  expect(end.players.A.discard).toHaveLength(8 - picks.length);
  revealed(end, picks);
});

test.each(["cn:629", "cn:12920"])(
  "Rare Candy %s cannot skip the first turn or same-turn bench restriction",
  (id) => {
    const opening = start([basic, basic, id, second]);
    const evolutions = (s: S) =>
      legalActions(s, "A", DEFAULT_RULE_SCRIPTS).filter((a) => a.kind === "evolve");
    expect(evolutions(opening)).toEqual([]);
    expect(can(opening, id)).toBe(false);
    const t = cycle(opening);
    const s = act(t, { kind: "play", card: hand(t, "A", basic) });
    const action = {
      kind: "evolve",
      target: 0,
      card: hand(s, "A", second),
      candy: hand(s, "A", id),
    } as const;
    expect(evolutions(s)).toEqual([action]);
    const end = resume(act(s, action));
    expect(
      prints(
        end,
        end.players.A.active!.layers.map((l) => l.card),
      ),
    ).toEqual([basic, second]);
    expect(prints(end, end.players.A.discard)).toEqual([id]);
  },
);

test("returning the Active Pokémon clears attachments and resumes promotion without a knockout", () => {
  const opening = start([basic, large, "cn:629", "cn:20727", second, tool, "cn:16126"], {
    benchA: [1],
  });
  expect(can(opening, "cn:20727")).toBe(false);
  const before = cycle(opening);
  const attached = attach(before, "cn:16126");
  const equipped = act(attached, { kind: "tool", card: hand(attached, "A", tool), target: 0 });
  const evolved = act(equipped, {
    kind: "evolve",
    target: 0,
    card: hand(equipped, "A", second),
    candy: hand(equipped, "A", "cn:629"),
  });
  const choosing = resume(play(evolved, "cn:20727"));
  expect(prompt(choosing).options).toHaveLength(2);
  const bench = resume(target(choosing, 1));
  expect(bench.players.A.bench).toEqual([]);
  expect(bench.players.A.active).toEqual(evolved.players.A.active);
  expect(prints(bench, bench.players.A.hand).at(-1)).toBe(large);
  const mid = resume(target(choosing, 0));
  expect(prompt(mid).kind).toBe("promote");
  expect(prints(mid, mid.players.A.hand).slice(-2)).toEqual([basic, second]);
  expect(prints(mid, mid.players.A.discard)).toEqual(["cn:629", "cn:16126", tool, "cn:20727"]);
  const end = resume(answer(mid, "A", { kind: "promote", bench: 0 }));
  expect(end.players.A.active?.id).toBe(evolved.players.A.bench[0]!.id);
  expect(end.current).toBe("A");
  expect(end.events.some((e) => e.type === "knockout" || e.type === "prize")).toBe(false);
});

// Reach 6:5 through a real knockout. Empty prize slots stay in the six-slot array.
function behind(s: S) {
  const hit = act(pass(s), { kind: "attack", attack: "hit" });
  const taken = answer(hit, "B", { kind: "prize", slots: [1] });
  return answer(taken, "A", { kind: "promote", bench: 0 });
}
const benches = { B: [basic, large, box], benchA: [1], benchB: [1, 2] };

test.each(["cn:16941", "cn:22156"])(
  "Counter Catcher %s needs a deficit and an opponent bench, Boss needs no deficit",
  (id) => {
    const noBench = cycle(start([basic, id, "cn:9432"]));
    expect(can(noBench, "cn:9432")).toBe(false);
    const noTarget = behind(start([basic, large, id], { benchA: [1] }));
    expect(can(noTarget, id)).toBe(false);
    const startState = start([basic, large, id, "cn:9432", "cn:13312"], benches);
    expect(can(startState, "cn:9432")).toBe(false);
    const equal = cycle(startState);
    expect(can(equal, id)).toBe(false);
    const boss = resume(target(play(equal, "cn:9432"), 0));
    expect(boss.players.B.active!.id).toBe(equal.players.B.bench[0]!.id);
    expect(can(boss, "cn:13312")).toBe(false);
    const s = behind(startState);
    expect(can(s, id)).toBe(true);
    const caught = resume(target(resume(play(s, id)), 1));
    expect(caught.players.B.active!.id).toBe(s.players.B.bench[1]!.id);
    expect(can(caught, "cn:9432")).toBe(true);
  },
);

test.each(["cn:13312", "cn:16992", "cn:22167"])(
  "Iono %s returns both hands face down then draws six and five",
  (id) => {
    const order = permutation(6).reverse();
    const before = behind(
      start([basic, large, id, "cn:16126", "cn:21851", "cn:964", "cn:20715"], {
        ...benches,
        tape: [order, order],
      }),
    );
    const end = resume(play(before, id));
    for (const side of ["A", "B"] as const) {
      const p = before.players[side],
        after = end.players[side];
      const draw = side === "A" ? 6 : 5;
      const returned = p.hand.filter((c) => before.instances[c]!.printId !== id);
      expect(after.hand).toEqual(p.deck.slice(0, draw));
      expect(after.deck).toEqual([...p.deck.slice(draw), ...returned.reverse()]);
      expect(after.deckEpoch).toEqual(p.deckEpoch);
      expect(handRefs(end, side).some((ref) => handRefs(before, side).includes(ref))).toBe(false);
    }
    revealed(end, []);
  },
);

test.each([false, true])(
  "Lillie draws eight only at exactly six remaining prizes (took one %s)",
  (took) => {
    let s = cycle(
      start([basic, large, "cn:21846", "cn:16126", "cn:21851"], {
        ...benches,
        tape: [permutation(took ? 52 : 51).reverse()],
      }),
    );
    if (took) {
      s = act(s, { kind: "attack", attack: "hit" });
      s = answer(s, "A", { kind: "prize", slots: [3] });
      s = pass(answer(s, "B", { kind: "promote", bench: 0 }));
    }
    const end = resume(play(s, "cn:21846"));
    const p = s.players.A;
    const shuffled = [
      ...p.deck,
      ...p.hand.filter((c) => s.instances[c]!.printId !== "cn:21846"),
    ].reverse();
    expect(end.players.A.hand).toEqual(shuffled.slice(0, took ? 6 : 8));
    expect(end.players.A.deck).toEqual(shuffled.slice(took ? 6 : 8));
    expect(end.players.A.deckEpoch).toBe(2);
    expect(end.players.B).toEqual(s.players.B);
    revealed(end, []);
  },
);

test.each(["cn:13312", "cn:21846"])(
  "both hands empty after declaring %s distinguishes returning a hand from shuffling a deck",
  (id) => {
    const s = start([basic, basic, basic, basic, large, large, id], {
      benchA: [1, 2, 3, 4, 5],
      B: [basic, basic, basic, basic, large, "cn:964", "cn:16129"],
      benchB: [1, 2, 3, 4],
      tape: [permutation(46), permutation(45)],
    });
    const b = pass(attach(s, "cn:16129"));
    const cost = act(b, { kind: "trainer", cards: [hand(b, "B", "cn:964")] });
    const paid = answer(cost, "B", {
      kind: "select_cards",
      cards: handRefs(cost, "B").filter((x) => x !== hand(cost, "B", "cn:964")),
    });
    const a = attach(pass(answer(paid, "B", { kind: "select_cards", cards: [] })), "cn:16129");
    expect(a.players.A.hand).toHaveLength(1);
    expect(a.players.B.hand).toEqual([]);
    expect(can(a, id)).toBe(id === "cn:21846");
    if (id === "cn:21846") expect(resume(play(a, id)).players.A.hand).toHaveLength(8);
  },
);

test("Iono still draws for both sides when only the opponent has cards to return", () => {
  const initial = start([basic, basic, basic, basic, large, large, "cn:13312"], {
    benchA: [1, 2, 3, 4, 5],
    tape: [permutation(7).reverse()],
  });
  const before = attach(cycle(attach(initial, "cn:16129")), "cn:16129");
  expect(before.players.A.hand).toHaveLength(1);
  const end = resume(play(before, "cn:13312"));
  expect(end.players.A.hand).toEqual(before.players.A.deck.slice(0, 6));
  expect(end.players.B.hand).toEqual(before.players.B.deck.slice(0, 6));
  expect(end.players.B.deck.slice(-7)).toEqual([...before.players.B.hand].reverse());
  revealed(end, []);
});

test("a second private search refuses a matching card's old reference after a reshuffle", () => {
  const s = start([basic, "cn:21837", "cn:21837"], {
    tail: [first],
    tape: [permutation(46), permutation(45)],
  });
  const one = play(s, "cn:21837");
  const stale = String(prompt(one).options[0]);
  const two = resume(play(select(one), "cn:21837"));
  expect(prompt(two).options).not.toContain(stale);
  reject(two, [stale]);
  revealed(resume(select(two, first)), [first]);
});
