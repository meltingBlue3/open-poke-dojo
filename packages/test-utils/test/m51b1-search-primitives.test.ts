import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, test } from "vitest";
import { advanceMatch, readMatch, type EffectNode, type MatchState } from "@open-poke-dojo/engine";
import { command, currentPrompt, opening } from "../src/index.js";
import { answer, cold, config, use } from "./scenarios.js";

function search(nodes: EffectNode[], top: string[], chosen: number) {
  const c = config(
    ["cn:209", "cn:30016"],
    ["cn:209"],
    [Array.from({ length: 46 - chosen }, (_, i) => 45 - chosen - i)],
    nodes,
  );
  c.decks.A.splice(14, top.length, ...top);
  return use(opening(c));
}
function select(s: MatchState, ...prints: string[]) {
  const p = currentPrompt(s);
  return answer(s, {
    kind: "select_cards",
    cards: prints.map((print) => p.candidates!.find((c) => c.print === print)!.searchRef),
  });
}
function reject(s: MatchState, ...prints: string[]) {
  const p = currentPrompt(s);
  expect(
    advanceMatch(
      s,
      command(s, "A", {
        kind: "select_cards",
        cards: prints.map((print) => p.candidates!.find((c) => c.print === print)!.searchRef),
      }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
}

test("an arbitrary composed predicate AND a legacy search filter may only select matching printed cards", () => {
  const pending = search(
    [
      {
        kind: "search_deck",
        filter: "pokemon",
        max: 2,
        predicate: { kind: "not", predicate: { kind: "name", value: "exclude me" } },
        reveal: true,
      },
      { kind: "shuffle_deck" },
    ],
    ["cn:209", "cn:9100", "cn:9001", "cn:881"],
    2,
  );
  const p = currentPrompt(pending);
  expect(p.candidates?.filter((c) => p.options.includes(c.searchRef)).map((c) => c.print)).toEqual([
    "cn:209",
    "cn:9100",
  ]);
  reject(pending, "cn:9001");
  reject(pending, "cn:881");
  const done = cold(select(cold(pending), "cn:209", "cn:9100"));
  expect(done.events.filter((e) => e.type === "cardsRevealed")).toEqual([
    { type: "cardsRevealed", seat: "A", cards: pending.players.A.deck.slice(0, 2) },
  ]);
});

test("a predicate-limited viewed subset may miss, shuffles all remaining cards once and reveals nothing", () => {
  const pending = search(
    [
      {
        kind: "look_top",
        count: 3,
        predicate: { kind: "category", value: "energy" },
        remainderDestination: "deck_shuffle",
      },
    ],
    ["cn:209", "cn:9100", "cn:9001", "cn:1"],
    0,
  );
  const p = currentPrompt(pending);
  expect(p).toMatchObject({ min: 0, max: 0, options: [] });
  expect(p.candidates?.map((c) => c.print)).toEqual(["cn:209", "cn:9100", "cn:9001"]);
  reject(pending, "cn:209");
  for (const o of [
    { role: "player", seat: "B" },
    { role: "spectator" },
    { role: "public_replay" },
  ] as const) {
    expect(readMatch(pending, o, DEFAULT_RULE_SCRIPTS)).toMatchObject({
      prompt: null,
      viewing: null,
    });
  }
  const done = cold(select(cold(pending)));
  expect(done.events.some((e) => e.type === "cardsRevealed")).toBe(false);
  expect(done.events.filter((e) => e.type === "deckShuffled")).toHaveLength(1);
  expect(done.players.A.deck).toEqual(pending.players.A.deck.slice().reverse());
});

test("buckets and a predicate compose without making an ineligible category selectable", () => {
  const pending = search(
    [
      {
        kind: "search_deck",
        buckets: ["pokemon", "supporter"],
        predicate: { kind: "category", value: "trainer" },
        reveal: true,
      },
      { kind: "shuffle_deck" },
    ],
    ["cn:209", "cn:9001", "cn:881"],
    1,
  );
  const p = currentPrompt(pending);
  expect(p).toMatchObject({ min: 0, max: 1 });
  expect(p.candidates?.filter((c) => p.options.includes(c.searchRef)).map((c) => c.print)).toEqual([
    "cn:9001",
  ]);
  reject(pending, "cn:209");
  reject(pending, "cn:881");
  const done = cold(select(cold(pending), "cn:9001"));
  expect(done.events.filter((e) => e.type === "cardsRevealed")).toEqual([
    { type: "cardsRevealed", seat: "A", cards: [pending.players.A.deck[1]] },
  ]);
});
