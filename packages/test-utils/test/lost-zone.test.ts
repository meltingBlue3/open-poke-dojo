import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, it } from "vitest";
import {
  advanceMatch,
  lookup,
  readMatch,
  type AbilitySlotId,
  type MatchState,
} from "@open-poke-dojo/engine";
import { command, currentPrompt, opening, permutation } from "../src/index.js";
import { actions, answer, cold, config, cycle, pass, stadium, tool, use } from "./scenarios.js";

function select(s: MatchState, ...indices: number[]) {
  return answer(s, {
    kind: "select_cards",
    cards: indices.map((i) => String(currentPrompt(s).options[i])),
  });
}

it("keeps five cards private, takes exactly three and sends only the unchosen two to the Lost Zone", () => {
  const c = config(
    ["cn:209", "cn:30016"],
    ["cn:209"],
    [],
    [{ kind: "look_top", count: 5, pickCount: 3, remainderDestination: "lost_zone" }],
  );
  c.decks.A.splice(14, 5, "cn:1", "cn:2", "cn:3", "cn:4", "cn:5");
  const before = opening(c);
  const pending = cold(use(before));
  const prompt = currentPrompt(pending);
  expect(prompt).toMatchObject({ min: 3, max: 3, exact: 3 });
  expect(prompt.candidates?.map((x) => x.print)).toEqual(["cn:1", "cn:2", "cn:3", "cn:4", "cn:5"]);
  expect(
    advanceMatch(
      pending,
      command(pending, "A", {
        kind: "select_cards",
        cards: prompt.options.slice(0, 2).map(String),
      }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
  const done = cold(select(pending, 0, 2, 4));
  expect(done.players.A.deck).toEqual(before.players.A.deck.slice(5));
  expect(done.players.A.hand.slice(-3)).toEqual([0, 2, 4].map((i) => before.players.A.deck[i]));
  for (const observer of [
    { role: "player", seat: "B" },
    { role: "public_replay" },
    { role: "spectator" },
  ] as const) {
    expect(readMatch(pending, observer, DEFAULT_RULE_SCRIPTS)).toMatchObject({ prompt: null });
    expect(readMatch(done, observer, DEFAULT_RULE_SCRIPTS)).toMatchObject({
      players: { A: { lostZone: ["cn:2", "cn:4"], discard: ["cn:30016"] } },
    });
  }
});

it("shows only Items in the viewed portion as selectable, reveals the pick and shuffles exactly once", () => {
  const c = config(
    ["cn:209", "cn:30016"],
    ["cn:209"],
    [permutation().slice(0, 45)],
    [{ kind: "look_top", count: 6, filter: "item", remainderDestination: "deck_shuffle" }],
  );
  c.decks.A.splice(14, 7, "cn:1", "cn:2", "cn:3", "cn:4", "cn:209", "cn:881", "cn:881");
  const mid = use(opening(c));
  expect(currentPrompt(mid).options).toHaveLength(1);
  const done = cold(select(mid, 0));
  expect(done.players.A.hand.at(-1)).toBe(mid.players.A.deck[5]);
  expect(done.players.A.deckEpoch).toBe(mid.players.A.deckEpoch + 1);
  expect(done.events).toContainEqual({
    type: "cardsRevealed",
    seat: "A",
    cards: [mid.players.A.deck[5]],
  });
});

it("gates a continuous cost waiver, Item and attack independently by their controller's Lost Zone", () => {
  const prepare = (lost: number) => {
    const c = config(
      ["cn:209", "cn:30016", "cn:881"],
      ["cn:209"],
      [],
      [{ kind: "look_top", count: lost + 1, remainderDestination: "lost_zone" }],
    );
    const mon = lookup(c.content, "cn:209"),
      item = lookup(c.content, "cn:881");
    if (mon.category !== "pokemon" || item.category !== "trainer") throw Error("fixtures");
    mon.attacks = [
      { id: "free", name: "一", cost: [3, 3, 11], damage: 10 },
      { id: "gate", name: "二", cost: [], damage: 0, requirements: { minLostZone: 10 } },
    ];
    mon.abilities = [
      {
        id: "waive" as AbilitySlotId,
        name: "减费",
        staticModifiers: [{ kind: "waive_attack_cost", scope: "self", minLostZone: 4 }],
      },
    ];
    item.minLostZone = 7;
    return actions(cycle(select(use(opening(c)), 0)))
      .filter((a) => a.kind === "trainer" || a.kind === "attack")
      .map((a) => (a.kind === "attack" ? a.attack : a.kind));
  };
  expect(prepare(3)).toEqual([]);
  expect(prepare(4)).toEqual(["free"]);
  expect(prepare(6)).toEqual(["free"]);
  expect(prepare(7)).toEqual(["trainer", "free"]);
  expect(prepare(9)).toEqual(["trainer", "free"]);
  expect(prepare(10)).toEqual(["trainer", "free", "gate"]);
});

it("requires a live Tool or Stadium before paying, commits the hand cost and sends the target to its owner's Lost Zone", () => {
  const c = config(
    ["cn:209", "cn:30016", "cn:11005", "cn:5"],
    ["cn:209", "cn:31032"],
    [],
    [
      { kind: "pay_discard_cost", destination: "lost_zone", count: 1 },
      { kind: "remove_field_card", targets: ["pokemon_tool", "stadium"], destination: "lost_zone" },
    ],
  );
  const before = opening(c);
  expect(actions(before).some((a) => a.kind === "trainer")).toBe(false);
  const ready = pass(tool(pass(stadium(before, "cn:11005")), "cn:31032"));
  const pending = cold(use(ready));
  expect(pending.staging).toHaveLength(0);
  const paid = cold(select(pending, 0));
  expect(paid.stack[0]?.costCommitted).toBe(true);
  expect(paid.players.A.lostZone).toHaveLength(1);
  expect(paid.players.A.discard).toHaveLength(0);
  expect(paid.staging).toHaveLength(1);
  expect(currentPrompt(paid).candidates?.map((c) => c.print)).toEqual(["cn:11005", "cn:31032"]);
  const noTool = cold(select(paid, 1));
  expect(noTool.players.B.active?.attachments).toHaveLength(0);
  expect(noTool.players.B.lostZone).toHaveLength(1);
  expect(noTool.players.A.discard).toEqual([paid.staging[0]!.card]);
  expect(noTool.stadium).toEqual(ready.stadium);
  const noStadium = cold(select(paid, 0));
  expect(noStadium.stadium).toBeNull();
  expect(noStadium.players.A.lostZone).toEqual([...paid.players.A.lostZone, ready.stadium!.card]);
  expect(noStadium.players.B.active?.attachments).toHaveLength(1);
});
