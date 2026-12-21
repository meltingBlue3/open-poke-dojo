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
  expect(advanceMatch(s, command(s, "A", { kind: "select_cards", cards })).status).toBe("rejected");
}

function search(node: EffectNode, prints: number[], count = 0) {
  const c = config(
    [209, 30016],
    [209],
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
  const s = cold(search(categories, [881, 881, 30021, 9001, 31003, 209], 4));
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
  reject(s, a!, p.candidates!.find((x) => x.print === 209)!.searchRef);
  const end = cold(select(s, b!, c!, d!, e!));
  expect(end.players.A.hand.slice(-4).map((id) => end.instances[id]!.printId)).toEqual([
    881, 30021, 9001, 31003,
  ]);
  expect(end.events.filter((x) => x.type === "cardsRevealed")).toHaveLength(1);
  expect(end.players.A.deckEpoch).toBe(2);
});

it("round-trips private groups and both policies take at most one card per group", () => {
  const s = search(categories, [881, 881, 30021, 9001, 31003], 4);
  const view = readMatch(s, { role: "player", seat: "A" });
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
  const a = search(categories, [881]),
    b = search(categories, [209]);
  for (const role of [
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const) {
    expect(readMatch(a, role)).toEqual(readMatch(b, role));
    expect(readMatch(select(a), role)).toEqual(readMatch(select(b), role));
  }
  expect(currentPrompt(b).options).toEqual([]);
  expect(cold(select(b)).players.A.deckEpoch).toBe(2);
});

it("restricts deck filters to printed basic energy, non-rule Pokémon, and genuine evolutions", () => {
  const pool = [30002, 209, 16257, 30011, 12713, 881];
  const matches = (n: EffectNode) => {
    const p = currentPrompt(search(n, pool));
    return [
      ...new Set(p.candidates!.filter((c) => p.options.includes(c.searchRef)).map((x) => x.print)),
    ];
  };
  expect(matches({ kind: "search_deck", max: 2, filter: "basic_energy" })).toEqual([1]);
  expect(matches({ kind: "search_deck", max: 1, filter: "no_rule_pokemon" })).toEqual([209]);
  expect(matches({ kind: "search_deck", buckets: ["evolution", "energy"] })).toEqual([
    1, 30002, 12713,
  ]);
});

it("does not require a second rule-box flag for a tagged Pokémon", () => {
  const c = config(
    [209, 30016],
    [209],
    [],
    [{ kind: "search_deck", filter: "no_rule_pokemon", max: 1 }],
  );
  c.decks.A.splice(20, 3, 209, 16257, 9100);
  delete lookup(c.content, 16257).hasRuleBox;
  lookup(c.content, 9100).ruleTags = ["ancient"];
  const p = currentPrompt(use(opening(c)));
  expect(p.candidates!.filter((x) => p.options.includes(x.searchRef)).map((x) => x.print)).toEqual([
    209, 9100,
  ]);
});

it("bounds direct placement by printed HP and open bench spaces", () => {
  const node: EffectNode = { kind: "search_deck", max: 2, filter: "bench_basic", maxHp: 70 };
  const c = config([209, 30016, 9100, 9100, 9101, 9101, 9102], [209], [], [node]);
  c.decks.A.splice(20, 3, 209, 209, 16257);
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
      [209, 30016, 881, 30002, 209, 1, 1],
      [209],
      [permutation().slice(0, 46), permutation().slice(0, 47)],
      [node, ...(destination === "deck" ? [{ kind: "shuffle_deck" } as const] : [])],
    );
    let s = opening(c);
    const source = s.players.A.hand[0]!;
    expect(actions(s).filter((a) => a.kind === "trainer")).toHaveLength(1);
    s = use(s, 881);
    const cost = currentPrompt(s).options.map(String);
    s = select(select(s, cost[1]!, cost[2]!));
    expect(s.players.A.discard.map((id) => s.instances[id]!.printId)).toEqual([30002, 209, 881]);
    s = cold(use(s));
    const p = currentPrompt(s);
    expect(p).toMatchObject({ zone: "discard", min: 1, max: 1, allowZero: false });
    expect(p.options).toHaveLength(1);
    reject(s);
    reject(s, p.candidates!.find((x) => x.print === 30002)!.searchRef);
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
      [209, 30016, 881, 9101],
      [209, 9100],
      [
        [5, 4, 3, 2, 1, 0],
        [1, 2, 3, 4, 5, 0],
      ],
      [
        { kind: "return_hand", side: "both", destination: "bottom" },
        { kind: "pause" },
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
      [209, 30016, 881, 9101],
      [209],
      [permutation().slice(0, 52).reverse()],
      [
        { kind: "return_hand", destination: "deck" },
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
  const c = config([30006, 30007, 212, 30016, 30021, 1, 209], [209], [], [bounce]);
  const board = opening(c, [6]);
  const evolved = evolve(cycle(evolve(cycle(attach(tool(board, 30021), 1)), 30007)), 212);
  const prompt = cold(use(evolved));
  expect(currentPrompt(prompt).options).toHaveLength(2);
  const s = cold(target(prompt, 0));
  const { A } = s.players;
  expect(A.active).toBeNull();
  expect(A.hand.slice(-3).map((id) => s.instances[id]!.printId)).toEqual([30006, 30007, 212]);
  expect(A.discard.map((id) => s.instances[id]!.printId)).toEqual([30021, 1, 30016]);
  expect(s.modifiers).toEqual([]);
  expect(s.staging).toEqual([]);
  expect(currentPrompt(s)).toMatchObject({ kind: "promote", seat: "A" });
  const end = cold(answer(s, { kind: "promote", bench: 0 }));
  expect(end.players.A.active).toEqual(evolved.players.A.bench[0]);
  expect(end.window).toBe("M");
  expect(end.events.some((e) => e.type === "prize" || e.type === "knockout")).toBe(false);
});

it("uses current role for attachments, and returning the last Pokémon awards no prizes", () => {
  const before = opening(config([209, 30016, 504], [209], [], [bounce]));
  const withTool = act(before, { kind: "role", card: ref(before, 504), target: 0 });
  const end = cold(target(use(withTool), 0));
  expect(end.players.A.discard.map((id) => end.instances[id]!.printId)).toEqual([504, 30016]);
  expect(end.events.some((e) => e.type === "knockout" || e.type === "prize")).toBe(false);
  expect(end.result?.winner).toBe("B");
});
