import { DEFAULT_RULE_SCRIPTS } from "../../rules/src/behaviors/index.js";
import { expect, test } from "vitest";
import { zonesOps, flowOps } from "../src/effects/operations.js";
import { fixtureTx, initial } from "./mutation-fixture.js";
import type { CardDefinitionId, GameplayCardId } from "../src/domain/identity.js";
import type { CardDefinition } from "../src/domain/content.js";
import { referenceEpochValid } from "../src/state/evidence.js";

function fixture() {
  const energy = (name: string): CardDefinition => ({
    definitionId: name as CardDefinitionId,
    gameplayId: name as GameplayCardId,
    name,
    category: "energy",
    basic: false,
    energyProfile: { units: [[4]] },
  });
  const ordinary = energy("ordinary"),
    prism = energy("prism");
  prism.ruleTags = ["prism_star"];
  const s = initial({
    matchId: "movement",
    rules: { version: "test", deckSize: 60, benchSize: 5, prizeCount: 6, copyLimit: 4 },
    content: {
      version: "test",
      definitions: { ordinary, prism },
      prints: {
        "cn:1": { printId: "cn:1", gameplayId: ordinary.gameplayId },
        "cn:2": { printId: "cn:2", gameplayId: prism.gameplayId },
      },
    },
    decks: {
      A: ["cn:1", "cn:2", "cn:1", "cn:1", "cn:1", "cn:1", "cn:1", "cn:1", "cn:1", "cn:1"],
      B: ["cn:1", "cn:1"],
    },
    random: { version: "xoshiro128ss-v1", seed: [1, 2, 3, 4] },
  });
  s.current = "A";
  return { s, tx: fixtureTx(s), p: s.players.A, ids: [...s.players.A.deck] };
}

test.each(["duplicate", "stale", "other seat"])(
  "rejects %s cost cards before changing the step",
  (reason) => {
    const { s, tx, p } = fixture();
    zonesOps.draw(tx, "A", "opening", 2);
    const first = p.hand[0]!;
    const bad =
      reason === "duplicate" ? first : reason === "stale" ? p.deck[0]! : s.players.B.deck[0]!;
    const before = structuredClone(s);
    expect(() => zonesOps.discard(tx, [first, bad], true)).toThrow();
    expect(s).toEqual(before);
  },
);

test("a mixed discard applies replacements per card and rotates the hand once", () => {
  const { s, tx, p, ids } = fixture();
  Object.defineProperty(s, "behaviors", { value: DEFAULT_RULE_SCRIPTS });
  zonesOps.draw(tx, "A", "opening", 3);
  zonesOps.discard(tx, [ids[1]!, ids[2]!]);
  expect(p.hand).toEqual([ids[0]]);
  expect(p.discard).toEqual([ids[2]]);
  expect(p.lostZone).toEqual([ids[1]]);
  expect(s.events.slice(-2)).toEqual([
    { type: "cardsDiscarded", seat: "A", cards: [ids[2]], fromHand: true },
    { type: "cardsLost", seat: "A", cards: [ids[1]] },
  ]);
  expect(referenceEpochValid(s, "A")).toBe(true);
});

test("deck and hand exchanges preserve positions and rotate only the affected references", () => {
  const { s, tx, p, ids } = fixture();
  zonesOps.draw(tx, "A", "opening", 3);
  p.prizes = [{ slot: 0, card: p.deck.pop()! }];
  zonesOps.swapHandDeckTop(tx, ids[1]!);
  expect(p.hand).toEqual([ids[0], ids[3], ids[2]]);
  expect([p.epoch, p.deckEpoch]).toEqual([1, 0]);
  zonesOps.swapPrizeWithDeckTop(tx, "A", 0);
  expect(p.prizes[0]!.card).toBe(ids[1]);
  expect(p.deck[0]).toBe(ids.at(-1));
  expect([p.epoch, p.deckEpoch]).toEqual([1, 1]);
  zonesOps.reorderDeckTop(tx, "A", [2, 0, 1]);
  expect(p.deck.slice(0, 3)).toEqual([ids[5], ids.at(-1), ids[4]]);
  expect(referenceEpochValid(s, "A")).toBe(true);
  expect([...p.deck, ...p.hand, p.prizes[0]!.card].sort()).toEqual(ids.sort());
});

test("shuffling a hand back rotates both epochs once, even with an empty hand", () => {
  const { s, tx, p, ids } = fixture();
  zonesOps.draw(tx, "A", "opening", 2);
  zonesOps.returnHand(tx, "A", "deck");
  zonesOps.returnHand(tx, "A", "deck");
  expect(p.hand).toEqual([]);
  expect([p.epoch, p.deckEpoch]).toEqual([2, 2]);
  expect(referenceEpochValid(s, "A")).toBe(true);
  expect([...p.deck].sort()).toEqual(ids.sort());
});

test("a prize keeps its slot on staging and cannot overwrite another occupied slot", () => {
  const { s, tx, p } = fixture();
  const card = p.deck.shift()!;
  p.prizes = [
    { slot: 0, card, faceUp: true },
    { slot: 1, card: p.deck.shift()! },
  ];
  zonesOps.moveCards(tx, {
    seat: "A",
    from: { prize: 0 },
    to: "staging",
    cards: [card],
    entry: { purpose: "prize_h_window", frameId: null, disposal: "hand", slot: 0 },
  });
  expect(p.prizes[0]).toEqual({ slot: 0, card: null });
  expect(s.staging).toMatchObject([{ owner: "A", slot: 0, card }]);
  const before = structuredClone(s);
  expect(() =>
    zonesOps.moveCards(tx, {
      seat: "A",
      from: "staging",
      to: "prize",
      slot: 1,
      cards: [card],
      reveal: "public",
    }),
  ).toThrow("prize destination");
  expect(s).toEqual(before);
  zonesOps.moveCards(tx, { seat: "A", from: "staging", to: "prize", slot: 0, cards: [card] });
  expect(s.staging).toHaveLength(0);
  expect(p.prizes[0]).toEqual({ slot: 0, card });
});

test("validates destination indices before withdrawal and distinguishes actor from controller", () => {
  const { s, tx, p } = fixture();
  zonesOps.draw(tx, "A", "opening", 1);
  const card = p.deck[0]!;
  flowOps.pushFrame(tx, [], [], "M");
  s.stack[0]!.actor = "B";
  const before = structuredClone(s);
  const move = { seat: "A", from: "deck", to: "hand", cards: [card], reveal: "actor" } as const;
  for (const position of [-1, 0.5, 2]) {
    expect(() => zonesOps.moveCards(tx, { ...move, position })).toThrow("insertion");
    expect(s).toEqual(before);
  }
  zonesOps.moveCards(tx, { ...move, position: 0 });
  expect(p.hand[0]).toBe(card);
  expect(s.events.at(-1)).toEqual({ type: "cardsInspected", seat: "B", cards: [card] });
  zonesOps.moveCards(tx, { ...move, cards: [p.deck[0]!], reveal: "owner" });
  expect(s.events.at(-1)).toMatchObject({ type: "cardsInspected", seat: "A" });
});
