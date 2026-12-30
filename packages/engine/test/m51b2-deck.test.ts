import { boardOps, flowOps } from "../src/effects/operations.js";
import { expect, test } from "vitest";
import { initial, fixtureTx } from "./mutation-fixture.js";
import { effectPrompt, validEffectChoice } from "../src/choices/effect.js";
import { getEffectHandler, validateStepState } from "../src/effects/handlers/registry.js";
import { deckEnergyAvailable } from "../src/choices/deck-energy.js";
import type { CardDefinition, MatchContentBundle } from "../src/domain/content.js";
import type { CardDefinitionId, GameplayCardId } from "../src/domain/identity.js";
import type { EffectNode, StepResult } from "../src/resolution/frame.js";
import type { Decision, MatchConfig } from "../src/state/model.js";

function fixture(n: EffectNode, prints: string[]) {
  const keys = ["pokemon", "fighting", "lightning", "trainer", "special"] as const;
  const model = (id: (typeof keys)[number]) => ({
    gameplayId: id as GameplayCardId,
    definitionId: id as CardDefinitionId,
    name: id,
  });
  const definitions: Record<string, CardDefinition> = {
    pokemon: {
      ...model("pokemon"),
      category: "pokemon",
      basic: true,
      hp: 90,
      attribute: 4,
      retreat: 0,
      weakness: null,
      resistance: null,
      attacks: [],
      abilities: [],
    },
    fighting: { ...model("fighting"), category: "energy", basic: true, provides: [6] },
    lightning: { ...model("lightning"), category: "energy", basic: true, provides: [4] },
    trainer: {
      ...model("trainer"),
      category: "trainer",
      subtype: "supporter",
      requires: "none",
      effect: [],
    },
    special: {
      ...model("special"),
      category: "energy",
      basic: false,
      energyProfile: { units: [[6]] },
    },
  };
  const content: MatchContentBundle = {
    version: "probe",
    definitions,
    prints: Object.fromEntries(
      keys.map((id, i) => [
        "cn:" + (i + 1),
        { printId: "cn:" + (i + 1), gameplayId: id as GameplayCardId },
      ]),
    ),
  };
  const config: MatchConfig = {
    matchId: "probe",
    rules: { version: "test", deckSize: 60, benchSize: 5, prizeCount: 6, copyLimit: 4 },
    content,
    decks: { A: ["cn:1", "cn:1", ...prints], B: ["cn:1"] },
    random: { version: "xoshiro128ss-v1", seed: [1, 2, 3, 4] },
  };
  const s = initial(config),
    tx = fixtureTx(s),
    p = s.players.A;
  boardOps.placeOnBench(tx, "A", p.deck.shift()!);
  p.active = p.bench.shift()!;
  boardOps.placeOnBench(tx, "A", p.deck.shift()!);
  flowOps.pushFrame(tx, [n], [], "M");
  const frame = s.stack.at(-1)!;
  const result = (actualCount: number, extra?: Partial<StepResult>): StepResult => ({
    actualCount,
    executed: actualCount > 0,
    visibleChange: actualCount > 0,
    blocked: false,
    ...extra,
  });
  const run = (answer?: Decision) =>
    getEffectHandler(n.kind).execute(
      {
        s,
        tx,
        frame,
        seat: "A",
        prompt: effectPrompt(s),
        answer,
        result,
        child: () => {
          throw Error("Unexpected nested frame");
        },
      },
      n,
    );
  return { s, tx, p, frame, run };
}

test("G10 zero-match search still shuffles with zero selected cards", () => {
  const { s, p, run } = fixture(
    { kind: "search_deck", max: 1, filter: "supporter", destination: "deck_top" },
    ["cn:2", "cn:3"],
  );
  expect(effectPrompt(s)?.options).toEqual([]);
  run({ kind: "select_cards", cards: [] });
  expect(p.deck).toHaveLength(2);
  expect(s.events.filter((e) => e.type === "deckShuffled")).toHaveLength(1);
  expect(p.hand).toHaveLength(0);
});
test("G14 top-five look shrinks to deck length, refuses empty-deck declaration and shuffles an empty selection", () => {
  const node = {
    kind: "attach_deck_energy",
    max: 2,
    lookTop: 5,
    attribute: 4,
    hostZone: "bench",
    remainderDestination: "deck_shuffle",
  } as const;
  const { s, p, run } = fixture(node, ["cn:3"]);
  expect(deckEnergyAvailable(s, "A", node)).toBe(true);
  expect(effectPrompt(s)).toMatchObject({ min: 0, max: 1, candidates: [{ print: "cn:3" }] });
  run({ kind: "select_cards", cards: [] });
  expect(p.deck).toHaveLength(1);
  expect(s.events.filter((e) => e.type === "deckShuffled")).toHaveLength(1);
  p.hand.push(...p.deck.splice(0));
  expect(deckEnergyAvailable(s, "A", node)).toBe(false);
});
test("G15 revealed qualifying top card goes to hand if all permitted hosts fail the predicate", () => {
  const n = {
    kind: "attach_deck_energy",
    max: 1,
    attribute: 6,
    hostZone: "bench",
    hostPredicate: { kind: "attribute", value: 6 },
    revealTop: true,
  } as const;
  const { s, p, run } = fixture(n, ["cn:2", "cn:3"]);
  expect(deckEnergyAvailable(s, "A", n)).toBe(true);
  const top = p.deck[0];
  expect(effectPrompt(s)).toBeNull();
  run();
  expect(p.hand).toEqual([top]);
  expect(p.bench[0]?.attachments).toHaveLength(0);
  expect(s.events.filter((e) => e.type === "cardsRevealed")).toEqual([
    { type: "cardsRevealed", seat: "A", cards: [top] },
  ]);
});
test("G15 restore validator rejects replacement of revealed top card by another eligible deeper card", () => {
  const n = {
    kind: "attach_deck_energy",
    max: 1,
    attribute: 6,
    hostZone: "bench",
    revealTop: true,
  } as const;
  const { s, p, frame, run } = fixture(n, ["cn:2", "cn:2", "cn:5"]);
  run();
  expect(validateStepState(s, frame)).toBe(true);
  expect(effectPrompt(s)?.options.map((x) => String(x).split("-").at(-1))).toEqual(["1"]);
  frame.stepState = { kind: "attach_deck_energy", cards: [p.deck[1]!], next: 0 };
  expect(validateStepState(s, frame)).toBe(false);
});
test("G16 discarding the final deck card does not draw from an empty deck", () => {
  const { s, p, run } = fixture({ kind: "look_top", count: 1, discardAndDraw: true }, ["cn:2"]);
  const top = p.deck[0];
  expect(effectPrompt(s)).toMatchObject({ min: 0, max: 1, candidates: [{ print: "cn:2" }] });
  run({ kind: "select_cards", cards: [] });
  expect(p.discard).toEqual([top]);
  expect(p.deck).toHaveLength(0);
  expect(p.hand).toHaveLength(0);
  expect(s.events.filter((e) => e.type === "draw")).toHaveLength(0);
});

test("exact bucket recovery counts eligible cards, excluding the paid or source card", () => {
  const { s, p, frame, run } = fixture(
    {
      kind: "recover_discard",
      buckets: [{ filter: "trainer", max: 2 }],
      exact: true,
      excludePaidCards: true,
      destination: "hand",
    },
    ["cn:4", "cn:4"],
  );
  p.discard.push(...p.deck.splice(0));
  const paid = p.discard[0]!;
  frame.locals.push({
    actualCount: 1,
    executed: false,
    visibleChange: true,
    blocked: false,
    paidCards: [paid],
  });
  const prompt = effectPrompt(s)!;
  expect(prompt).toMatchObject({ min: 1, max: 1, exact: 1 });
  expect(prompt.options).toHaveLength(1);
  const answer = { kind: "select_cards", cards: prompt.options } as Decision;
  expect(validEffectChoice(prompt, answer)).toBe(true);
  run(answer);
  expect(p.discard).toEqual([paid]);
  expect(p.hand).toHaveLength(1);
});
