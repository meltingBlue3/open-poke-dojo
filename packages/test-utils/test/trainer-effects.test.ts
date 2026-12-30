import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, it } from "vitest";
import {
  advanceMatch,
  handRefs,
  lookup,
  readMatch,
  type MatchState,
  type EffectNode,
} from "@open-poke-dojo/engine";
import { PromptSchema } from "@open-poke-dojo/protocol";
import { chooseObserverInput, policyFacts } from "@open-poke-dojo/simulator";
import { command, currentPrompt, opening, permutation } from "../src/index.js";
import {
  act,
  actions,
  answer,
  attack,
  attach,
  auto,
  cold,
  config,
  cycle,
  evolve,
  ref,
  tool,
  use,
} from "./scenarios.js";

function select(s: MatchState, ...cards: string[]) {
  return answer(s, { kind: "select_cards", cards });
}

function reject(s: MatchState, ...cards: string[]) {
  expect(
    advanceMatch(s, command(s, "A", { kind: "select_cards", cards }), DEFAULT_RULE_SCRIPTS).status,
  ).toBe("rejected");
}

function search(node: EffectNode, prints: string[], count = 0) {
  const c = config(
    ["cn:209", "cn:30016"],
    ["cn:209"],
    [permutation().slice(0, 46 - count)],
    [node, { kind: "shuffle_deck" }],
  );
  c.decks.A.splice(18, prints.length, ...prints);
  return use(opening(c));
}

const categories: EffectNode = {
  kind: "search_deck",
  buckets: ["item", "pokemon_tool", "supporter", "stadium"],
  reveal: true,
};

it("enforces one per category in a single private search, even after restore", () => {
  const s = cold(
    search(categories, ["cn:881", "cn:881", "cn:30021", "cn:9001", "cn:31003", "cn:209"], 4),
  );
  const p = currentPrompt(s);
  expect(p).toMatchObject({ min: 0, max: 4, zone: "deck" });
  expect(p.candidates?.filter((x) => x.bucket).map((x) => x.bucket)).toEqual([
    "item",
    "item",
    "pokemon_tool",
    "supporter",
    "stadium",
  ]);
  const [a, b, c, d, e] = p.options.map(String);
  reject(s, a!, b!);
  reject(s, a!, p.candidates!.find((x) => x.print === "cn:209")!.searchRef);
  const end = cold(select(s, b!, c!, d!, e!));
  expect(end.players.A.hand.slice(-4).map((id) => end.instances[id]!.printId)).toEqual([
    "cn:881",
    "cn:30021",
    "cn:9001",
    "cn:31003",
  ]);
  expect(end.events.filter((x) => x.type === "cardsRevealed")).toHaveLength(1);
  expect(end.players.A.deckEpoch).toBe(2);
});

it("round-trips private groups and both policies take at most one card per group", () => {
  const s = search(categories, ["cn:881", "cn:881", "cn:30021", "cn:9001", "cn:31003"], 4);
  const view = readMatch(s, { role: "player", seat: "A" }, DEFAULT_RULE_SCRIPTS);
  if (!("prompt" in view) || !view.prompt) throw Error("missing prompt");
  expect(PromptSchema.parse(view.prompt)).toEqual(currentPrompt(s));
  for (const mode of ["beginner", "tactical"] as const) {
    const choice = chooseObserverInput(view, "A", mode, () => 0.999, policyFacts(s.config.content));
    if (choice.type !== "decision" || choice.decision.kind !== "select_cards")
      throw Error("missing selection");
    expect(choice.decision.cards).toHaveLength(4);
    expect(cold(answer(s, choice.decision)).players.A.deck).toHaveLength(42);
  }
});

it("does not reveal whether a bucket has a match before or after a zero pick", () => {
  const a = search(categories, ["cn:881"]),
    b = search(categories, ["cn:209"]);
  for (const role of [
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const) {
    expect(readMatch(a, role, DEFAULT_RULE_SCRIPTS)).toEqual(
      readMatch(b, role, DEFAULT_RULE_SCRIPTS),
    );
    expect(readMatch(select(a), role, DEFAULT_RULE_SCRIPTS)).toEqual(
      readMatch(select(b), role, DEFAULT_RULE_SCRIPTS),
    );
  }
  expect(currentPrompt(b).options).toEqual([]);
  expect(cold(select(b)).players.A.deckEpoch).toBe(2);
});

it("restricts deck filters to printed basic energy, non-rule Pokémon, and genuine evolutions", () => {
  const pool = ["cn:30002", "cn:209", "cn:16257", "cn:30011", "cn:12713", "cn:881"];
  const matches = (n: EffectNode) => {
    const p = currentPrompt(search(n, pool));
    return [
      ...new Set(p.candidates!.filter((c) => p.options.includes(c.searchRef)).map((x) => x.print)),
    ];
  };
  expect(matches({ kind: "search_deck", max: 2, filter: "basic_energy" })).toEqual(["cn:1"]);
  expect(matches({ kind: "search_deck", max: 1, filter: "no_rule_pokemon" })).toEqual(["cn:209"]);
  expect(matches({ kind: "search_deck", buckets: ["evolution", "energy"] })).toEqual([
    "cn:1",
    "cn:30002",
    "cn:12713",
  ]);
});

it("does not require a second rule-box flag for a tagged Pokémon", () => {
  const c = config(
    ["cn:209", "cn:30016"],
    ["cn:209"],
    [],
    [{ kind: "search_deck", filter: "no_rule_pokemon", max: 1 }],
  );
  c.decks.A.splice(20, 3, "cn:209", "cn:16257", "cn:9100");
  delete lookup(c.content, "cn:16257").hasRuleBox;
  lookup(c.content, "cn:9100").ruleTags = ["ancient"];
  const p = currentPrompt(use(opening(c)));
  expect(p.candidates!.filter((x) => p.options.includes(x.searchRef)).map((x) => x.print)).toEqual([
    "cn:209",
    "cn:9100",
  ]);
});

it("bounds direct placement by printed HP and open bench spaces", () => {
  const node: EffectNode = { kind: "search_deck", max: 2, filter: "bench_basic", maxHp: 70 };
  const c = config(
    ["cn:209", "cn:30016", "cn:9100", "cn:9100", "cn:9101", "cn:9101", "cn:9102"],
    ["cn:209"],
    [],
    [node],
  );
  c.decks.A.splice(20, 3, "cn:209", "cn:209", "cn:16257");
  const s = use(opening(c, [2, 3, 4, 5]));
  expect(currentPrompt(s)).toMatchObject({
    max: 1,
    options: [expect.any(String), expect.any(String)],
  });
  reject(s, ...currentPrompt(s).options.map(String));
  const end = cold(select(s, String(currentPrompt(s).options[1])));
  expect(end.players.A.bench).toHaveLength(5);
  expect(actions(opening(c, [2, 3, 4, 5, 6])).some((x) => x.kind === "trainer")).toBe(false);
});

it.each(["hand", "deck"] as const)(
  "recovers from a mixed discard to %s using the unfiltered pile positions",
  (destination) => {
    const max = destination === "hand" ? 1 : 3;
    const node: EffectNode = {
      kind: "recover_discard",
      filters: ["pokemon", "basic_energy"],
      destination,
      max,
    };
    const c = config(
      ["cn:209", "cn:30016", "cn:881", "cn:30002", "cn:209", "cn:1", "cn:1"],
      ["cn:209"],
      [permutation().slice(0, 46), permutation().slice(0, 47)],
      [node, ...(destination === "deck" ? [{ kind: "shuffle_deck" } as const] : [])],
    );
    let s = opening(c);
    const source = s.players.A.hand[0]!;
    expect(actions(s).filter((a) => a.kind === "trainer")).toHaveLength(1);
    s = use(s, "cn:881");
    const cost = currentPrompt(s).options.map(String);
    s = select(select(s, cost[1]!, cost[2]!));
    expect(s.players.A.discard.map((id) => s.instances[id]!.printId)).toEqual([
      "cn:30002",
      "cn:209",
      "cn:881",
    ]);
    s = cold(use(s));
    const p = currentPrompt(s);
    expect(p).toMatchObject({ zone: "discard", min: 1, max: 1, allowZero: false });
    expect(p.options).toHaveLength(1);
    reject(s);
    reject(s, p.candidates!.find((x) => x.print === "cn:30002")!.searchRef);
    const recovered = s.players.A.discard[1]!;
    const end = cold(select(s, String(p.options[0])));
    expect(end.players.A[destination].at(-1)).toBe(recovered);
    expect(end.players.A.discard).toEqual([s.players.A.discard[0], s.players.A.discard[2], source]);
    expect(end.events).toContainEqual({ type: "cardsRevealed", seat: "A", cards: [recovered] });
    expect(end.players.A.deckEpoch).toBe(destination === "deck" ? 3 : 2);
  },
);

it("shuffles only both hands before either draw, rotates hand references and resumes in between", () => {
  const before = opening(
    config(
      ["cn:209", "cn:30016", "cn:881", "cn:9101"],
      ["cn:209", "cn:9100"],
      [
        [5, 4, 3, 2, 1, 0],
        [1, 2, 3, 4, 5, 0],
      ],
      [
        { kind: "move_hand", count: "all", side: "both", destination: "bottom" },
        { kind: "behavior", id: "verify.pause" },
        { kind: "draw_cards", side: "both", count: "remaining_prizes" },
      ],
    ),
  );
  const mid = cold(use(before));
  const { A, B } = before.players;
  expect(mid.players.A.deck).toEqual([...A.deck, ...A.hand.slice(1).reverse()]);
  expect(mid.players.B.deck).toEqual([...B.deck, ...B.hand.slice(1), B.hand[0]]);
  const end = cold(auto(mid));
  for (const seat of ["A", "B"] as const) {
    expect(mid.players[seat].hand).toEqual([]);
    expect(end.players[seat].hand).toEqual(before.players[seat].deck.slice(0, 6));
    expect(handRefs(end, seat).some((x) => handRefs(before, seat).includes(x))).toBe(false);
    expect(end.players[seat].deckEpoch).toBe(1);
  }
  expect(end.events.some((x) => x.type === "cardsRevealed" || x.type === "deckShuffled")).toBe(
    false,
  );
});

it("shuffles the whole deck with the remaining hand and applies a configurable prize threshold", () => {
  const before = opening(
    config(
      ["cn:209", "cn:30016", "cn:881", "cn:9101"],
      ["cn:209"],
      [permutation().slice(0, 52).reverse()],
      [
        { kind: "move_hand", count: "all", destination: "deck" },
        { kind: "draw_cards", count: { whenRemaining: 6, then: 8, otherwise: 6 } },
      ],
    ),
  );
  const end = cold(use(before));
  const { A, B } = before.players;
  expect(end.players.A.hand).toEqual([...A.deck, ...A.hand.slice(1)].reverse().slice(0, 8));
  expect(end.players.A.deckEpoch).toBe(2);
  expect(end.players.B).toEqual(B);
});

const bounce: EffectNode = { kind: "return_pokemon" };
function target(s: MatchState, index: number) {
  return answer(s, { kind: "select_target", target: String(currentPrompt(s).options[index]) });
}

it("returns every evolution layer, discards attachments, and promotes only at the effect checkpoint", () => {
  const c = config(
    ["cn:30006", "cn:30007", "cn:212", "cn:30016", "cn:30021", "cn:1", "cn:209"],
    ["cn:209"],
    [],
    [bounce],
  );
  const board = opening(c, [6]);
  const evolved = evolve(
    cycle(evolve(cycle(attach(tool(board, "cn:30021"), "cn:1")), "cn:30007")),
    "cn:212",
  );
  const prompt = cold(use(evolved));
  expect(currentPrompt(prompt).options).toHaveLength(2);
  const s = cold(target(prompt, 0));
  const { A } = s.players;
  expect(A.active).toBeNull();
  expect(A.hand.slice(-3).map((id) => s.instances[id]!.printId)).toEqual([
    "cn:30006",
    "cn:30007",
    "cn:212",
  ]);
  expect(A.discard.map((id) => s.instances[id]!.printId)).toEqual(["cn:30021", "cn:1", "cn:30016"]);
  expect(s.modifiers).toEqual([]);
  expect(s.staging).toEqual([]);
  expect(currentPrompt(s)).toMatchObject({ kind: "promote", seat: "A" });
  const end = cold(answer(s, { kind: "promote", bench: 0 }));
  expect(end.players.A.active).toEqual({
    ...evolved.players.A.bench[0],
    movedToActiveTurn: s.turn,
  });
  expect(end.window).toBe("M");
  expect(end.events.some((e) => e.type === "prize" || e.type === "knockout")).toBe(false);
});

it("uses current role for attachments, and returning the last Pokémon awards no prizes", () => {
  const before = opening(config(["cn:209", "cn:30016", "cn:504"], ["cn:209"], [], [bounce]));
  const withTool = act(before, { kind: "role", card: ref(before, "cn:504"), target: 0 });
  const end = cold(target(use(withTool), 0));
  expect(end.players.A.discard.map((id) => end.instances[id]!.printId)).toEqual([
    "cn:504",
    "cn:30016",
  ]);
  expect(end.events.some((e) => e.type === "knockout" || e.type === "prize")).toBe(false);
  expect(end.result?.winner).toBe("B");
});

it("limits direct placement to each player's personal first turn", () => {
  const c = config(
    ["cn:209", "cn:30016"],
    ["cn:209", "cn:30016"],
    [],
    [{ kind: "search_deck", filter: "bench_basic", max: 2 }],
  );
  const card = lookup(c.content, "cn:30016");
  if (card.category !== "trainer") throw Error("fixture");
  card.firstTurnOnly = true;
  let s = opening(c);
  for (const expected of [true, true, false, false]) {
    expect(actions(s).some((a) => a.kind === "trainer")).toBe(expected);
    s = act(s, { kind: "pass" });
  }
});
it("distinguishes an HP cap on any Pokémon, a basic attribute union and direct placement by exact name", () => {
  const state = (step: EffectNode) => {
    const c = config(["cn:209", "cn:30016"], ["cn:209"], [], [step]);
    const mon = lookup(c.content, "cn:12713");
    if (mon.category !== "pokemon") throw Error("fixture");
    mon.hp = 90;
    c.decks.A.splice(14, 6, "cn:31029", "cn:12713", "cn:5", "cn:30002", "cn:209", "cn:9100");
    return use(opening(c));
  };
  const prints = (s: MatchState) => {
    const p = currentPrompt(s);
    return p.candidates!.filter((c) => p.options.includes(c.searchRef)).map((c) => c.print);
  };
  expect(prints(state({ kind: "search_deck", filter: "pokemon", max: 1, maxHp: 90 }))).toEqual([
    "cn:12713",
    "cn:209",
  ]);
  expect(
    prints(state({ kind: "search_deck", filter: "basic_pokemon_or_energy", attribute: 5, max: 1 })),
  ).toEqual(["cn:31029", "cn:5"]);
  const mid = state({ kind: "search_deck", filter: "bench_named", name: "沙奈朵ex", max: 3 });
  expect(prints(mid)).toEqual(["cn:12713"]);
  const done = cold(select(mid, String(currentPrompt(mid).options[0])));
  expect(done.players.A.bench[0]!.layers[0]!.card).toBe(mid.players.A.deck[1]);
});

function emptyHand(c: ReturnType<typeof config>) {
  const d = lookup(c.content, "cn:881");
  if (d.category !== "trainer") throw Error("fixture");
  d.effect = [
    { kind: "move_hand", destination: "discard", count: "all" },
    { kind: "draw_cards", count: 1 },
  ];
}
it("recovers from disjoint public buckets in one decision, requiring at least one and at most two of each", () => {
  const c = config(
    ["cn:209", "cn:881", "cn:209", "cn:209", "cn:9100", "cn:5", "cn:3"],
    ["cn:209"],
    [],
    [
      {
        kind: "recover_discard",
        destination: "hand",
        buckets: [
          { filter: "pokemon", max: 2 },
          { filter: "basic_energy", max: 2 },
        ],
      },
    ],
  );
  emptyHand(c);
  c.decks.A[14] = "cn:30016";
  const pending = cold(use(use(opening(c), "cn:881")));
  const p = currentPrompt(pending);
  expect(p).toMatchObject({ min: 1, max: 4, zone: "discard" });
  const cards = p.options.map(String);
  reject(pending);
  reject(pending, ...cards.slice(0, 3));
  reject(pending, ...cards.slice(3, 6));
  expect(cold(select(pending, ...cards.slice(3, 5))).players.A.hand).toEqual(
    pending.players.A.discard.slice(3, 5),
  );
  const view = readMatch(pending, { role: "player", seat: "A" }, DEFAULT_RULE_SCRIPTS);
  if (!("prompt" in view)) throw Error("player");
  expect(PromptSchema.parse(view.prompt)).toMatchObject({ min: 1, max: 4 });
  for (const mode of ["beginner", "tactical"] as const) {
    const d = chooseObserverInput(view, "A", mode, () => 0.99, policyFacts(c.content));
    if (d.type !== "decision") throw Error("missing decision");
    expect(cold(answer(pending, d.decision)).players.A.hand).toHaveLength(4);
  }
});

it("puts only an opposing discarded Basic on that opponent's Bench, with room required", () => {
  const prepare = (full: boolean) => {
    const c = config(
      ["cn:209", "cn:30016"],
      ["cn:209", "cn:881", "cn:9100", "cn:9100", "cn:9100", "cn:9101", "cn:9101"],
      [],
      [{ kind: "bench_from_discard", side: "opponent", max: 1 }],
    );
    c.decks.B[13] = "cn:209";
    emptyHand(c);
    const before = opening(c, [], full ? [2, 3, 4, 5, 6] : []);
    expect(actions(before).some((a) => a.kind === "trainer")).toBe(false);
    return act(use(act(before, { kind: "pass" }), "cn:881"), { kind: "pass" });
  };
  expect(actions(prepare(true)).some((a) => a.kind === "trainer")).toBe(false);
  const mid = cold(use(prepare(false)));
  expect(currentPrompt(mid)).toMatchObject({
    seat: "A",
    targetSeat: "B",
    zone: "discard",
    min: 1,
    max: 1,
  });
  const done = cold(select(mid, String(currentPrompt(mid).options[0])));
  expect(done.players.A.bench).toEqual([]);
  expect(done.players.B.bench[0]?.layers[0]?.card).toBe(mid.players.B.discard[0]);
});

it("switches a Basic only, healing the outgoing host after a successful switch", () => {
  const c = config(
    ["cn:209", "cn:9100", "cn:30016", "cn:881"],
    ["cn:209"],
    [],
    [{ kind: "switch_active", side: "self", target: "active", basicOnly: true, healOutgoing: 30 }],
  );
  const setup = lookup(c.content, "cn:881");
  if (setup.category !== "trainer") throw Error("fixture");
  setup.effect = [
    { kind: "select_target", side: "self", zone: "active" },
    { kind: "place_counter", count: 5 },
  ];
  const before = use(opening(c, [1]), "cn:881");
  const damaged = answer(before, {
    kind: "select_target",
    target: String(currentPrompt(before).options[0]),
  });
  const mid = cold(use(damaged));
  const done = cold(
    answer(mid, { kind: "select_target", target: String(currentPrompt(mid).options[0]) }),
  );
  expect(done.players.A.bench[0]).toMatchObject({
    id: before.players.A.active!.id,
    damageCounters: 2,
  });
  expect(done.players.A.active?.damageCounters).toBe(0);
  const evo = config(["cn:31029", "cn:12713", "cn:9100", "cn:30016"]);
  const cart = lookup(evo.content, "cn:30016"),
    original = lookup(c.content, "cn:30016");
  if (cart.category !== "trainer" || original.category !== "trainer") throw Error("item");
  cart.effect = original.effect;
  expect(
    actions(evolve(cycle(opening(evo, [2])), "cn:12713")).some((a) => a.kind === "trainer"),
  ).toBe(false);
});

it("each player chooses their own switch, opponent first, skipping only the empty Bench", () => {
  const prepare = (a: boolean, b: boolean) => {
    const c = config(
      ["cn:209", "cn:9100", "cn:30016"],
      ["cn:209", "cn:9100"],
      [],
      [
        { kind: "switch_active", side: "opponent", target: "active", chooser: "opponent" },
        { kind: "switch_active", side: "self", target: "active" },
      ],
    );
    const rope = lookup(c.content, "cn:30016");
    if (rope.category !== "trainer") throw Error("item");
    rope.requires = "either_bench";
    return opening(c, a ? [1] : [], b ? [1] : []);
  };
  const swap = (s: MatchState) =>
    answer(s, { kind: "select_target", target: String(currentPrompt(s).options[0]) });
  expect(actions(prepare(false, false)).some((a) => a.kind === "trainer")).toBe(false);
  expect(currentPrompt(use(prepare(true, false))).seat).toBe("A");
  expect(cold(swap(use(prepare(false, true)))).next.type).toBe("action");
  const b = cold(use(prepare(true, true)));
  expect(currentPrompt(b).seat).toBe("B");
  const a = cold(swap(b));
  expect(currentPrompt(a).seat).toBe("A");
  expect(cold(swap(a)).events.filter((e) => e.type === "switched")).toEqual([
    { type: "switched", seat: "B" },
    { type: "switched", seat: "A" },
  ]);
});

it("makes a conditional shuffle-draw depend on the opponent's remaining Prizes and draws different counts", () => {
  function prepare(prizes: number) {
    const c = config(
      ["cn:209", "cn:209", "cn:30016"],
      ["cn:31030"],
      [permutation().slice(0, 51), permutation().slice(0, 53 + prizes)],
      [
        { kind: "move_hand", count: "all", side: "both", destination: "deck" },
        { kind: "draw_cards", count: 6 },
        { kind: "draw_cards", side: "opponent", count: 2 },
      ],
    );
    lookup(c.content, "cn:209").prizes = prizes;
    const d = lookup(c.content, "cn:30016");
    if (d.category !== "trainer") throw Error("item");
    d.maxOpponentPrizes = 3;
    const before = opening(c, [1]);
    expect(actions(before).some((a) => a.kind === "trainer")).toBe(false);
    const mid = attack(act(before, { kind: "pass" }), "lethal");
    return answer(answer(mid, { kind: "prize", slots: permutation().slice(0, prizes) }), {
      kind: "promote",
      bench: 0,
    });
  }
  expect(actions(prepare(2)).some((a) => a.kind === "trainer")).toBe(false);
  const done = cold(use(prepare(3)));
  expect(done.players.A.hand).toHaveLength(6);
  expect(done.players.B.hand).toHaveLength(2);
});
it("draws and discards the Stadium, allowing either effect to resolve alone", () => {
  const c = config(
    ["cn:209", "cn:30016", "cn:11005"],
    ["cn:209"],
    [],
    [
      { kind: "draw_cards", count: 3 },
      { kind: "remove_field_card", targets: ["stadium"], destination: "discard" },
    ],
  );
  const worker = lookup(c.content, "cn:30016");
  if (worker.category !== "trainer") throw Error("fixture");
  worker.requires = "deck_or_stadium";
  const before = opening(c);
  const done = cold(use(act(before, { kind: "stadium", card: ref(before, "cn:11005") })));
  expect(done.players.A.deck).toHaveLength(43);
  expect(done.stadium).toBeNull();
  expect(done.players.A.discard.map((id) => done.instances[id]!.printId)).toEqual([
    "cn:11005",
    "cn:30016",
  ]);
  expect(cold(use(before)).players.A.deck).toHaveLength(43);
});

it("projects coin flips, discard cost filterDesc, and pinned historical event turns across turns", () => {
  const c = config(
    ["cn:209", "cn:30016", "cn:881", "cn:1", "cn:2"],
    ["cn:209"],
    [true],
    [
      { kind: "pay_discard_cost", count: 1 },
      { kind: "coins", count: 1 },
      { kind: "draw_cards", count: 1 },
    ],
  );
  const start = opening(c);
  const paying = cold(use(start, "cn:30016"));
  const payView = readMatch(paying, { role: "player", seat: "A" }, DEFAULT_RULE_SCRIPTS);
  if (payView.role === "verifier") throw Error("unexpected verifier view");
  expect(payView.prompt).toMatchObject({ zone: "hand", filterDesc: "discard_cost" });

  const afterFlip = cold(select(paying, String(currentPrompt(paying).options[0])));
  const later = cold(act(act(afterFlip, { kind: "pass" }), { kind: "pass" }));
  expect(later.turn).toBe(3);

  for (const observer of [
    { role: "player", seat: "A" },
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const) {
    const view = readMatch(later, observer, DEFAULT_RULE_SCRIPTS);
    if (view.role === "verifier") throw Error("unexpected verifier view");
    const coinIdx = view.events.findIndex((e) => e.type === "coinFlipped");
    expect(coinIdx).toBeGreaterThanOrEqual(0);
    expect(view.events[coinIdx]).toEqual({
      type: "coinFlipped",
      seat: "A",
      flips: [true],
      print: "cn:30016",
    });
    expect(view.eventTurns).toHaveLength(view.events.length);
    expect(view.eventTurns[coinIdx]).toBe(1);
    expect(JSON.stringify(view)).not.toContain(afterFlip.players.A.discard[0]!);
  }
});

it("allows an already-paid discard cost to be recovered before later prompts", () => {
  const c = config(
    ["cn:209", "cn:30016", "cn:5"],
    ["cn:209"],
    [],
    [
      { kind: "pay_discard_cost", count: 1 },
      { kind: "optional", nodes: [] },
      { kind: "recover_discard", filters: ["basic_energy"], destination: "hand", max: 1 },
      { kind: "optional", nodes: [] },
    ],
  );
  const start = use(opening(c));
  const paid = start.players.A.hand.find((id) => start.instances[id]!.printId === "cn:5")!;
  const payRef = handRefs(start, "A")[start.players.A.hand.indexOf(paid)]!;
  const afterPay = select(start, payRef);
  const recovery = answer(afterPay, { kind: "choose_option", option: 0 });
  const done = cold(select(recovery, String(currentPrompt(recovery).options[0])));
  expect(done.players.A.hand).toContain(paid);
  expect(currentPrompt(done).kind).toBe("choose_option");
  expect(cold(answer(done, { kind: "choose_option", option: 0 })).stack).toEqual([]);
});

it("does not count a paired trainer's second reserved source as a discard cost", () => {
  for (const payable of [false, true]) {
    const c = config(
      ["cn:209", "cn:30016", "cn:30016", ...(payable ? ["cn:881"] : [])],
      ["cn:209"],
      [],
      [
        { kind: "pay_discard_cost", count: 1, filter: "item" },
        { kind: "draw_cards", count: 1 },
      ],
    );
    const trainer = lookup(c.content, "cn:30016");
    if (trainer.category !== "trainer") throw Error("fixture");
    trainer.pairPlayCount = 2;
    trainer.ruleTags = [];
    const s = opening(c);
    const pair = actions(s).find((a) => a.kind === "trainer" && a.cards.length === 2);
    expect(Boolean(pair)).toBe(payable);
    if (pair) {
      const prompt = act(s, pair);
      const options = currentPrompt(prompt).options;
      expect(options).toHaveLength(1);
      expect(cold(select(prompt, String(options[0]))).stack).toEqual([]);
    }
  }
});

it("excludes ancestor payments from nested discard recovery", () => {
  const c = config(
    ["cn:209", "cn:30016", "cn:5"],
    ["cn:209"],
    [],
    [
      { kind: "pay_discard_cost", count: 1 },
      {
        kind: "sequence",
        nodes: [
          {
            kind: "recover_discard",
            filters: ["basic_energy"],
            destination: "hand",
            max: 1,
            excludePaidCards: true,
          },
          { kind: "optional", nodes: [] },
        ],
      },
    ],
  );
  const start = use(opening(c));
  const paid = start.players.A.hand.find((id) => start.instances[id]!.printId === "cn:5")!;
  const payRef = handRefs(start, "A")[start.players.A.hand.indexOf(paid)]!;
  const afterPay = cold(select(start, payRef));
  expect(currentPrompt(afterPay).kind).toBe("choose_option");
  expect(afterPay.players.A.discard).toContain(paid);
  expect(cold(answer(afterPay, { kind: "choose_option", option: 0 })).stack).toEqual([]);
});
