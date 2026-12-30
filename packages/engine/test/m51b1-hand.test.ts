import { flowOps } from "../src/effects/operations.js";
import { describe, expect, it } from "vitest";
import { initial, instanceId, fixtureTx } from "./mutation-fixture.js";
import { effectPrompt, validEffectChoice } from "../src/choices/effect.js";
import { resolve } from "../src/lifecycle/resolution.js";
import { meetsDeckRequirements } from "../src/legality/deck-requirements.js";
import type { EffectNode } from "../src/resolution/frame.js";
import type { CardDefinitionId, GameplayCardId } from "../src/domain/identity.js";
import type { MatchConfig } from "../src/state/model.js";

const key = "energy" as GameplayCardId;
const cfg: MatchConfig = {
  matchId: "ordered-hand-unit",
  rules: { version: "test", deckSize: 60, benchSize: 5, prizeCount: 6, copyLimit: 4 },
  content: {
    version: "test",
    prints: { "cn:1": { printId: "cn:1", gameplayId: key } },
    definitions: {
      [key]: {
        name: "Energy",
        gameplayId: key,
        definitionId: "energy.v1" as CardDefinitionId,
        category: "energy",
        basic: true,
        provides: [4],
      },
    },
  },
  decks: { A: ["cn:1", "cn:1", "cn:1"], B: ["cn:1", "cn:1", "cn:1"] },
  random: { version: "xoshiro128ss-v1", seed: [1, 2, 3, 4] },
};
function setup() {
  const s = initial(cfg);
  for (const seat of ["A", "B"] as const) s.players[seat].hand = s.players[seat].deck.splice(0);
  return { s, tx: fixtureTx(s) };
}
const back: EffectNode = { kind: "move_hand", count: "all", destination: "bottom" };
const draw: EffectNode = { kind: "draw_cards", count: 1 };
describe("ordered hand and deck prerequisites", () => {
  it("evaluates a draw after, not before, a guaranteed return", () => {
    const { s } = setup();
    expect(meetsDeckRequirements(s, "A", [back, draw])).toBe(true);
    expect(meetsDeckRequirements(s, "A", [draw, back])).toBe(false);
    expect(meetsDeckRequirements(s, "A", [{ kind: "optional", nodes: [back] }, draw])).toBe(false);
    expect(meetsDeckRequirements(s, "A", [{ kind: "sequence", nodes: [back] }, draw])).toBe(true);
    expect(meetsDeckRequirements(s, "A", [{ ...back, side: "opponent" }, draw])).toBe(false);
    expect(
      meetsDeckRequirements(s, "A", [
        { ...back, side: "both" },
        { ...draw, side: "opponent" },
      ]),
    ).toBe(true);
    s.players.A.hand = [];
    expect(meetsDeckRequirements(s, "A", [back, draw])).toBe(false);
  });
  it("checks a draw-until against the hand size after the return", () => {
    const { s } = setup();
    s.players.A.deck.push(s.players.A.hand.pop()!);
    const until: EffectNode = { kind: "draw_cards", count: { untilHand: 2 } };
    expect(meetsDeckRequirements(s, "A", [until])).toBe(false);
    expect(meetsDeckRequirements(s, "A", [back, until])).toBe(true);
  });
});
describe("self-chosen hand discard", () => {
  it.each(["self", "opponent"] as const)(
    "issues only the owner's refs and discards from %s",
    (side) => {
      const { s, tx } = setup();
      const actor = side === "self" ? "A" : "B";
      flowOps.pushFrame(
        tx,
        [{ kind: "move_hand", destination: "discard", count: 2, side }],
        [],
        "M",
      );
      resolve(tx);
      const p = effectPrompt(s)!;
      expect(p).toMatchObject({ seat: actor, min: 2, max: 2, exact: 2 });
      const cards = p.options.slice(-2).map(String);
      expect(validEffectChoice(p, { kind: "select_cards", cards: [cards[0]!, cards[0]!] })).toBe(
        false,
      );
      resolve(tx, { kind: "select_cards", cards });
      expect(s.players[actor].discard).toEqual([instanceId(actor, 1), instanceId(actor, 2)]);
      expect(s.players[actor].hand).toEqual([instanceId(actor, 0)]);
      expect(s.players[actor === "A" ? "B" : "A"].hand).toHaveLength(3);
    },
  );
  it("does not ask a player with no cards for a selection", () => {
    const { s, tx } = setup();
    s.players.B.hand = [];
    flowOps.pushFrame(
      tx,
      [{ kind: "move_hand", destination: "discard", count: 2, side: "opponent" }],
      [],
      "M",
    );
    expect(effectPrompt(s)).toBeNull();
  });
});
