import { DEFAULT_RULE_SCRIPTS } from "@open-poke-dojo/rules";
import { expect, it } from "vitest";
import {
  advanceMatch,
  checkInvariants,
  clone,
  lookup,
  readMatch,
  restoreMatch,
  type MatchState,
} from "@open-poke-dojo/engine";
import { buildBattleViewEnvelope } from "@open-poke-dojo/protocol";
import { command, currentPrompt, opening } from "../src/index.js";
import { answer, attack, cold, config, cycle, pass, use } from "./scenarios.js";

const reverse = [5, 4, 3, 2, 1, 0];
function setup(first: string, second = "cn:3") {
  const c = config(
    ["cn:209", "cn:30016", "cn:30016"],
    ["cn:209"],
    [reverse, reverse],
    [{ kind: "behavior", id: "prize.exchange", params: { consumeSource: true } }],
  );
  delete lookup(c.content, "cn:30016").ruleTags;
  c.decks.A.splice(7, 6, first, second, "cn:881", "cn:5", "cn:30002", "cn:2");
  return use(opening(c));
}
const choose = (s: MatchState, ...cards: string[]) => answer(s, { kind: "select_cards", cards });
const observers = [
  { role: "player", seat: "B" },
  { role: "spectator" },
  { role: "public_replay" },
] as const;
function paired(a: MatchState, b: MatchState) {
  for (const o of observers) {
    expect(readMatch(a, o, DEFAULT_RULE_SCRIPTS)).toEqual(readMatch(b, o, DEFAULT_RULE_SCRIPTS));
    const wire = (s: MatchState) =>
      buildBattleViewEnvelope(s, o, "online_matchmaking", () => "opaque");
    expect(wire(a)).toEqual(wire(b));
    expect(wire(a).prompt).toBeNull();
  }
}

it("privately views every occupied Prize and rotates references on a zero pick whether or not a Basic is present", () => {
  const a = cold(setup("cn:9100")),
    b = cold(setup("cn:12713"));
  paired(a, b);
  const p = currentPrompt(a);
  expect(p).toMatchObject({ seat: "A", zone: "prizes", min: 0, max: 1, allowZero: true });
  expect(p.candidates?.map((c) => c.print)).toEqual([
    "cn:9100",
    "cn:3",
    "cn:881",
    "cn:5",
    "cn:30002",
    "cn:2",
  ]);
  expect(p.options).toEqual([p.candidates![0]!.searchRef]);
  expect(currentPrompt(b).options).toEqual([]);
  const invalid = p.candidates![1]!.searchRef;
  for (const seat of ["A", "B"] as const)
    expect(
      advanceMatch(
        a,
        command(a, seat, { kind: "select_cards", cards: [invalid] }),
        DEFAULT_RULE_SCRIPTS,
      ).status,
    ).toBe("rejected");
  const done = cold(choose(a));
  paired(done, cold(choose(b)));
  expect(done.players.A.discard).toEqual([a.staging[0]!.card]);
  expect(done.players.A.prizes.map((x) => x.card)).toEqual(
    a.players.A.prizes.map((x) => x.card).reverse(),
  );
  expect(done.events.some((e) => e.type === "cardsRevealed")).toBe(false);
  expect(done.players.A.deckEpoch).toBe(a.players.A.deckEpoch);
  const again = cold(use(done));
  const old = p.candidates!.map((c) => c.searchRef);
  expect(currentPrompt(again).candidates?.some((c) => old.includes(c.searchRef))).toBe(false);
  expect(
    advanceMatch(
      again,
      command(again, "A", { kind: "select_cards", cards: [old[0]!] }),
      DEFAULT_RULE_SCRIPTS,
    ).status,
  ).toBe("rejected");
});

it("replaces the selected Prize with the staged source before shuffling, revealing only the chosen Basic", () => {
  const a = setup("cn:9100", "cn:3"),
    b = setup("cn:9100", "cn:4");
  const take = (s: MatchState) => choose(s, String(currentPrompt(s).options[0]));
  const done = take(a);
  const restored = restoreMatch(JSON.parse(JSON.stringify(a)), a.config, DEFAULT_RULE_SCRIPTS);
  if (restored.status !== "restored") throw Error("resume");
  expect(take(restored.state)).toEqual(done);
  expect(cold(done)).toEqual(done);
  paired(done, take(b));
  const selected = a.players.A.prizes[0]!.card!;
  expect(done.players.A.hand.at(-1)).toBe(selected);
  expect(done.players.A.prizes[5]!.card).toBe(a.staging[0]!.card);
  expect(done.players.A.discard).toEqual([]);
  expect(done.staging).toEqual([]);
  expect(done.events.filter((e) => e.type === "cardsRevealed")).toEqual([
    { type: "cardsRevealed", seat: "A", cards: [selected] },
  ]);
  expect(done.events.some((e) => e.type === "prize")).toBe(false);
  expect(checkInvariants(done, DEFAULT_RULE_SCRIPTS)).toEqual([]);
  const corrupt = clone(done);
  corrupt.players.A.prizes[5]!.card = selected;
  expect(checkInvariants(corrupt, DEFAULT_RULE_SCRIPTS).map((e) => e.code)).toEqual(
    expect.arrayContaining(["I02", "I07"]),
  );
  expect(restoreMatch(corrupt, a.config, DEFAULT_RULE_SCRIPTS).status).toBe("invalid");
});

it("leaves taken slots vacant and later draws the replacement through the ordinary prize window", () => {
  const c = config(
    ["cn:31030", "cn:30016"],
    ["cn:209", "cn:209", "cn:209"],
    [[4, 3, 2, 1, 0]],
    [{ kind: "behavior", id: "prize.exchange", params: { consumeSource: true } }],
  );
  c.decks.A[8] = "cn:9100";
  const ready = cycle(opening(c, [], [1, 2]));
  const earned = attack(ready, "lethal");
  const taken = answer(earned, { kind: "prize", slots: [2] });
  const mid = cold(use(pass(answer(taken, { kind: "promote", bench: 0 }))));
  expect(currentPrompt(mid).candidates).toHaveLength(5);
  const swapped = cold(choose(mid, String(currentPrompt(mid).options[0])));
  expect(swapped.players.A.prizes[2]!.card).toBeNull();
  expect(swapped.players.A.prizes[4]!.card).toBe(mid.staging[0]!.card);
  const again = cold(answer(attack(swapped, "lethal"), { kind: "prize", slots: [4] }));
  expect(again.players.A.hand).toContain(mid.staging[0]!.card);
  expect(again.players.A.prizes[4]!.card).toBeNull();
});
