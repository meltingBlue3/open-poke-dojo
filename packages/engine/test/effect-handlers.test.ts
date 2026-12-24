import { describe, expect, expectTypeOf, it } from "vitest";
import type { CardDefinitionId, GameplayCardId } from "../src/domain/identity.js";
import type { MatchConfig } from "../src/state/model.js";
import type { EffectNode, StepState } from "../src/resolution/frame.js";
import { initial, instanceId, Mutation } from "../src/effects/mutate.js";
import { getEffectHandler, validateStepState } from "../src/effects/handlers/registry.js";
import type { NodeOf } from "../src/effects/handlers/types.js";

const energy = "energy" as GameplayCardId;
const creature = "creature" as GameplayCardId;
const config: MatchConfig = {
  matchId: "handler-unit",
  rules: { version: "test", deckSize: 60, benchSize: 5, prizeCount: 6, copyLimit: 4 },
  content: {
    version: "test",
    prints: {
      1: { printId: 1, gameplayId: energy },
      2: { printId: 2, gameplayId: creature },
    },
    definitions: {
      [energy]: {
        gameplayId: energy,
        definitionId: "energy" as CardDefinitionId,
        name: "Energy",
        category: "energy",
        basic: true,
        provides: [3],
      },
      [creature]: {
        gameplayId: creature,
        definitionId: "creature" as CardDefinitionId,
        name: "Creature",
        category: "pokemon",
        basic: true,
        hp: 60,
        attribute: 3,
        weakness: null,
        resistance: null,
        retreat: 1,
        attacks: [],
        abilities: [],
      },
    },
  },
  decks: { A: [1, 2, 2, 1, 2], B: [1, 2, 1, 2] },
  random: { version: "xoshiro128ss-v1", seed: [1, 2, 3, 4] },
};
const a = (i: number) => instanceId("A", i);
const b = (i: number) => instanceId("B", i);

function fixture(...nodes: EffectNode[]) {
  const s = initial(config);
  const m = new Mutation(s);
  s.players.A.deck = [];
  s.players.B.hand = s.players.B.deck.splice(0, 3);
  s.players.A.prizes = [
    { slot: 0, card: a(0), faceUp: true },
    { slot: 1, card: a(4), faceUp: true },
  ];
  m.placeOnBench("A", a(1));
  m.placeOnBench("A", a(2));
  m.bind(a(3), s.players.A.bench[0]!, "hand");
  m.pushFrame(nodes, [], "M");
  return { m, s, frame: s.stack.at(-1)! };
}

describe("effect handler registry", () => {
  it.each([
    "discard_prize_attach_energy",
    "move_basic_energy",
    "shuffle_opponent_hand_card",
    "shuffle_opponent_hand_cards",
    "heal_bench",
  ] as const)("looks up %s by kind", (kind) => {
    const handler = getEffectHandler(kind);
    expect(handler?.kind).toBe(kind);
    expect(handler?.prompt).toBeTypeOf("function");
    expect(handler?.execute).toBeTypeOf("function");
    expect(handler?.validateStepState === undefined).toBe(kind === "heal_bench");
  });

  it("leaves other effects in the legacy dispatcher and extracts individual node kinds", () => {
    expect(getEffectHandler("draw_cards")).toBeUndefined();
    expect(getEffectHandler("discard_all_self_energy")).toBeUndefined();
    expect(getEffectHandler("discard_source")).toBeUndefined();
    expectTypeOf<NodeOf<"discard_prize_attach_energy">>().toEqualTypeOf<{
      kind: "discard_prize_attach_energy";
    }>();
    expectTypeOf<NodeOf<"shuffle_opponent_hand_card">>().toEqualTypeOf<{
      kind: "shuffle_opponent_hand_card";
    }>();
  });
});

describe("exclusive frame stepState", () => {
  it("accepts absent state and rejects a mismatched or missing step", () => {
    const { s, frame } = fixture({ kind: "shuffle_opponent_hand_card" });
    expect(validateStepState(s, frame)).toBe(true);
    frame.stepState = { kind: "shuffle_opponent_hand_card", inspected: b(0) };
    expect(validateStepState(s, frame)).toBe(true);
    frame.stepState = { kind: "move_basic_energy", movingEnergy: a(3) };
    expect(validateStepState(s, frame)).toBe(false);
    frame.stepState = { kind: "shuffle_opponent_hand_card", inspected: b(0) };
    frame.stepIndex++;
    expect(validateStepState(s, frame)).toBe(false);
  });

  it("rejects private state for a registered handler without a validator or an unregistered node", () => {
    const { s, frame } = fixture({ kind: "heal_bench", count: 1 }, { kind: "shuffle_deck" });
    // Deliberately malformed input crossing the runtime validation boundary.
    frame.stepState = { kind: "heal_bench" } as unknown as StepState;
    expect(validateStepState(s, frame)).toBe(false);
    frame.stepIndex++;
    frame.stepState = { kind: "shuffle_deck" } as unknown as StepState;
    expect(validateStepState(s, frame)).toBe(false);
  });

  it("validates a face-up Energy Prize", () => {
    const { s, frame } = fixture({ kind: "discard_prize_attach_energy" });
    frame.stepState = { kind: "discard_prize_attach_energy", burstPrize: a(0) };
    expect(validateStepState(s, frame)).toBe(true);
    delete s.players.A.prizes[0]!.faceUp;
    expect(validateStepState(s, frame)).toBe(false);
    frame.stepState = { kind: "discard_prize_attach_energy", burstPrize: a(4) };
    expect(validateStepState(s, frame)).toBe(false);
    frame.stepState = { kind: "discard_prize_attach_energy", burstPrize: b(0) };
    expect(validateStepState(s, frame)).toBe(false);
  });

  it("validates movable Basic Energy with its attribute and attachment", () => {
    const { s, frame } = fixture({ kind: "move_basic_energy", attribute: 3 });
    frame.stepState = { kind: "move_basic_energy", movingEnergy: a(3) };
    expect(validateStepState(s, frame)).toBe(true);
    frame.nodes[0] = { kind: "move_basic_energy", attribute: 2 };
    expect(validateStepState(s, frame)).toBe(false);
    frame.nodes[0] = { kind: "move_basic_energy" };
    frame.stepState = { kind: "move_basic_energy", movingEnergy: a(0) };
    expect(validateStepState(s, frame)).toBe(false);
  });

  it("validates a single inspected card in the opponent hand", () => {
    const { s, frame } = fixture({ kind: "shuffle_opponent_hand_card" });
    frame.stepState = { kind: "shuffle_opponent_hand_card", inspected: b(1) };
    expect(validateStepState(s, frame)).toBe(true);
    s.players.B.hand.splice(1, 1);
    expect(validateStepState(s, frame)).toBe(false);
  });

  it("validates partial blind picks, final inspected cards and their exclusivity", () => {
    const { s, frame } = fixture({ kind: "shuffle_opponent_hand_cards", count: 3 });
    const valid: StepState[] = [
      { kind: "shuffle_opponent_hand_cards", blindSelected: [1, 0] },
      { kind: "shuffle_opponent_hand_cards", inspectedCards: [b(2), b(1), b(0)] },
    ];
    for (const state of valid) {
      frame.stepState = state;
      expect(validateStepState(s, frame)).toBe(true);
    }
    const invalid: StepState[] = [
      { kind: "shuffle_opponent_hand_cards" },
      { kind: "shuffle_opponent_hand_cards", blindSelected: [0, 0] },
      { kind: "shuffle_opponent_hand_cards", blindSelected: [3] },
      { kind: "shuffle_opponent_hand_cards", blindSelected: [-1] },
      { kind: "shuffle_opponent_hand_cards", blindSelected: [0.5] },
      { kind: "shuffle_opponent_hand_cards", blindSelected: [0, 1, 2] },
      { kind: "shuffle_opponent_hand_cards", inspectedCards: [b(1)] },
      { kind: "shuffle_opponent_hand_cards", inspectedCards: [b(0), b(0), b(2)] },
      { kind: "shuffle_opponent_hand_cards", inspectedCards: [b(0), b(1), b(3)] },
      {
        kind: "shuffle_opponent_hand_cards",
        blindSelected: [0],
        inspectedCards: [b(0), b(1), b(2)],
      },
    ];
    for (const state of invalid) {
      frame.stepState = state;
      expect(validateStepState(s, frame), JSON.stringify(state)).toBe(false);
    }
  });

  it("clears the temporary state on complete, even for the next step of the same kind", () => {
    const node = { kind: "shuffle_opponent_hand_card" } as const;
    const { s, m, frame } = fixture(node, node);
    m.inspectOpponent(0);
    expect(frame.stepState?.kind).toBe(node.kind);
    expect(validateStepState(s, frame)).toBe(true);
    m.complete({ executed: true, visibleChange: true, actualCount: 1, blocked: false });
    expect(frame.stepIndex).toBe(1);
    expect(frame).not.toHaveProperty("stepState");
    expect(validateStepState(s, frame)).toBe(true);
  });

  it("clears the temporary state on expandStep without advancing the frame", () => {
    const node = { kind: "shuffle_opponent_hand_cards", count: 2 } as const;
    const { s, m, frame } = fixture(node);
    m.selectBlindHandCard(0, node.count);
    expect(frame.stepState).toEqual({ kind: node.kind, blindSelected: [0] });
    expect(validateStepState(s, frame)).toBe(true);
    m.expandStep([{ kind: "heal_bench", count: 1 }]);
    expect(frame.stepIndex).toBe(0);
    expect(frame.nodes[0]).toEqual({ kind: "heal_bench", count: 1 });
    expect(frame).not.toHaveProperty("stepState");
    expect(validateStepState(s, frame)).toBe(true);
  });
});
