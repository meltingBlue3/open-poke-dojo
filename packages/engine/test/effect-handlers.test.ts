import { DEFAULT_RULE_SCRIPTS } from "../../rules/src/behaviors/index.js";
import {
  attachmentOps,
  boardOps,
  combatOps,
  flowOps,
  zonesOps,
} from "../src/effects/operations.js";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import type { AbilitySlotId, CardDefinitionId, GameplayCardId } from "../src/domain/identity.js";
import type { MatchConfig, PlayerPrompt } from "../src/state/model.js";
import type { EffectNode, StepState } from "../src/resolution/frame.js";
import { resolve } from "../src/lifecycle/resolution.js";
import { project } from "../src/visibility/projector.js";
import { effectPrompt } from "../src/choices/effect.js";
import { initial, instanceId, fixtureTx } from "./mutation-fixture.js";
import {
  getEffectHandler,
  EFFECT_NODE_KINDS,
  projectEffectPromptMeta,
  validateStepState,
} from "../src/effects/handlers/registry.js";
import type { NodeOf } from "../src/effects/handlers/types.js";

const energy = "energy" as GameplayCardId;
const creature = "creature" as GameplayCardId;
const config: MatchConfig = {
  matchId: "handler-unit",
  rules: { version: "test", deckSize: 60, benchSize: 5, prizeCount: 6, copyLimit: 4 },
  content: {
    version: "test",
    prints: {
      "cn:1": { printId: "cn:1", gameplayId: energy },
      "cn:2": { printId: "cn:2", gameplayId: creature },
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
  decks: { A: ["cn:1", "cn:2", "cn:2", "cn:1", "cn:2"], B: ["cn:1", "cn:2", "cn:1", "cn:2"] },
  random: { version: "xoshiro128ss-v1", seed: [1, 2, 3, 4] },
};
const a = (i: number) => instanceId("A", i);
const b = (i: number) => instanceId("B", i);

function fixture(...nodes: EffectNode[]) {
  const s = initial(config);
  Object.assign(s, { behaviors: DEFAULT_RULE_SCRIPTS });
  const tx = fixtureTx(s);
  s.players.A.deck = [];
  s.players.B.hand = s.players.B.deck.splice(0, 3);
  s.players.A.prizes = [
    { slot: 0, card: a(0), faceUp: true },
    { slot: 1, card: a(4), faceUp: true },
  ];
  boardOps.placeOnBench(tx, "A", a(1));
  boardOps.placeOnBench(tx, "A", a(2));
  attachmentOps.bind(tx, a(3), s.players.A.bench[0]!, "hand");
  flowOps.pushFrame(tx, nodes, [], "M");
  return { tx, s, frame: s.stack.at(-1)! };
}

describe("effect handler registry", () => {
  it("keeps every shared effect handler and the public list immutable", () => {
    expect(Object.isFrozen(EFFECT_NODE_KINDS)).toBe(true);
    for (const kind of EFFECT_NODE_KINDS)
      expect(Object.isFrozen(getEffectHandler(kind)), kind).toBe(true);
  });
  it.each(["behavior", "shuffle_opponent_hand_cards", "heal"] as const)(
    "looks up %s by kind",
    (kind) => {
      const handler = getEffectHandler(kind);
      expect(handler?.kind).toBe(kind);
      expect(handler?.prompt).toBeTypeOf("function");
      expect(handler?.execute).toBeTypeOf("function");
      expect(handler?.validateStepState === undefined).toBe(kind === "heal");
    },
  );

  it("registers formerly legacy effects and extracts individual node kinds", () => {
    expect(getEffectHandler("attach_deck_energy").kind).toBe("attach_deck_energy");
    expect(getEffectHandler("evolve_from_deck").kind).toBe("evolve_from_deck");
    expect(getEffectHandler("move_counters").kind).toBe("move_counters");
    expectTypeOf<NodeOf<"behavior">["id"]>().toBeString();
    expectTypeOf<NodeOf<"shuffle_opponent_hand_cards">>().toEqualTypeOf<{
      kind: "shuffle_opponent_hand_cards";
      count: number;
    }>();
  });
});

describe("exclusive frame stepState", () => {
  it("accepts absent state and rejects a mismatched or missing step", () => {
    const { s, frame } = fixture({ kind: "shuffle_opponent_hand_cards", count: 1 });
    expect(validateStepState(s, frame)).toBe(true);
    frame.stepState = { kind: "shuffle_opponent_hand_cards", inspectedCards: [b(0)] };
    expect(validateStepState(s, frame)).toBe(true);
    frame.stepState = { kind: "behavior", id: "energy.transfer", data: { card: a(3) } };
    expect(validateStepState(s, frame)).toBe(false);
    frame.stepState = { kind: "shuffle_opponent_hand_cards", inspectedCards: [b(0)] };
    frame.stepIndex++;
    expect(validateStepState(s, frame)).toBe(false);
  });

  it("rejects private state for a registered handler without a validator or another registered handler without a validator", () => {
    const { s, frame } = fixture(
      { kind: "heal", target: "bench", amount: "all", count: 1 },
      { kind: "shuffle_deck" },
    );
    // Deliberately malformed input crossing the runtime validation boundary.
    frame.stepState = { kind: "heal", target: "bench", amount: "all" } as unknown as StepState;
    expect(validateStepState(s, frame)).toBe(false);
    frame.stepIndex++;
    frame.stepState = { kind: "shuffle_deck" } as unknown as StepState;
    expect(validateStepState(s, frame)).toBe(false);
  });

  it("validates a face-up Energy Prize", () => {
    const { s, frame } = fixture({ kind: "behavior", id: "prize.energy" });
    frame.stepState = { kind: "behavior", id: "prize.energy", data: { card: a(0) } };
    expect(validateStepState(s, frame)).toBe(true);
    delete s.players.A.prizes[0]!.faceUp;
    expect(validateStepState(s, frame)).toBe(false);
    frame.stepState = { kind: "behavior", id: "prize.energy", data: { card: a(4) } };
    expect(validateStepState(s, frame)).toBe(false);
    frame.stepState = { kind: "behavior", id: "prize.energy", data: { card: b(0) } };
    expect(validateStepState(s, frame)).toBe(false);
  });

  it("validates movable Basic Energy with its attribute and attachment", () => {
    const { s, frame } = fixture({
      kind: "behavior",
      id: "energy.transfer",
      params: { attribute: 3 },
    });
    frame.stepState = { kind: "behavior", id: "energy.transfer", data: { card: a(3) } };
    expect(validateStepState(s, frame)).toBe(true);
    frame.nodes[0] = { kind: "behavior", id: "energy.transfer", params: { attribute: 2 } };
    expect(validateStepState(s, frame)).toBe(false);
    frame.nodes[0] = { kind: "behavior", id: "energy.transfer" };
    frame.stepState = { kind: "behavior", id: "energy.transfer", data: { card: a(0) } };
    expect(validateStepState(s, frame)).toBe(false);
  });

  it("validates a single inspected card in the opponent hand", () => {
    const { s, frame } = fixture({ kind: "shuffle_opponent_hand_cards", count: 1 });
    frame.stepState = { kind: "shuffle_opponent_hand_cards", inspectedCards: [b(1)] };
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
    const node = { kind: "shuffle_opponent_hand_cards", count: 1 } as const;
    const { s, tx, frame } = fixture(node, node);
    zonesOps.selectBlindHandCard(tx, 0, node.count);
    expect(frame.stepState?.kind).toBe(node.kind);
    expect(validateStepState(s, frame)).toBe(true);
    flowOps.complete(tx, { executed: true, visibleChange: true, actualCount: 1, blocked: false });
    expect(frame.stepIndex).toBe(1);
    expect(frame).not.toHaveProperty("stepState");
    expect(validateStepState(s, frame)).toBe(true);
  });

  it("clears the temporary state on expandStep without advancing the frame", () => {
    const node = { kind: "shuffle_opponent_hand_cards", count: 2 } as const;
    const { s, tx, frame } = fixture(node);
    zonesOps.selectBlindHandCard(tx, 0, node.count);
    expect(frame.stepState).toEqual({ kind: node.kind, blindSelected: [0] });
    expect(validateStepState(s, frame)).toBe(true);
    flowOps.expandStep(tx, [{ kind: "heal", target: "bench", amount: "all", count: 1 }]);
    expect(frame.stepIndex).toBe(0);
    expect(frame.nodes[0]).toEqual({ kind: "heal", target: "bench", amount: "all", count: 1 });
    expect(frame).not.toHaveProperty("stepState");
    expect(validateStepState(s, frame)).toBe(true);
  });
});

describe("effect handler dispatch", () => {
  it("registers all 34 effect kinds", () => {
    const migrated = [
      "behavior",
      "attach_deck_energy",
      "attach_effect_energy",
      "evolve_from_deck",
      "move_counters",

      "additional_discard",
      "allocate_damage_counters",
      "bench_from_discard",
      "choose",
      "coins",
      "condition",
      "conditional",
      "dependent",
      "discard_attached_energy",
      "move_hand",
      "draw_cards",
      "heal",
      "inspect_hand",
      "look_top",
      "modifier",
      "optional",
      "pay_discard_cost",
      "place_counter",
      "random_branch",
      "recover_discard",
      "remove_field_card",
      "return_pokemon",
      "search_deck",
      "select_cards",
      "select_target",
      "sequence",
      "shuffle_deck",
      "shuffle_opponent_hand_cards",
      "switch_active",
    ] as const;
    expectTypeOf<(typeof migrated)[number]>().toEqualTypeOf<EffectNode["kind"]>();
    expect(new Set(migrated).size).toBe(34);
    for (const kind of migrated) expect(getEffectHandler(kind).kind).toBe(kind);
    expect(() => getEffectHandler("unknown" as EffectNode["kind"])).toThrow(
      "unregistered effect handler: unknown",
    );
  });
  it.each([
    { kind: "behavior", id: "verify.pause" },
    { kind: "behavior", id: "verify.rps", params: { reward: "draw" } },
    { kind: "coins", count: 1 },
    { kind: "random_branch", heads: [], tails: [] },
    { kind: "behavior", id: "verify.designate" },
    { kind: "behavior", id: "verify.borrow", params: { from: "rival_hand" } },
    { kind: "behavior", id: "verify.discard_energy" },
  ] satisfies EffectNode[])("stops resolution on a suspended $kind", (node) => {
    const { tx, s, frame } = fixture(node, { kind: "shuffle_deck" });
    s.config.rules.granular = true;
    Object.assign(s, { behaviors: DEFAULT_RULE_SCRIPTS });
    if (node.kind === "behavior" && node.id === "verify.discard_energy")
      s.players.A.active = s.players.A.bench.shift()!;
    if (node.kind === "coins" || node.kind === "random_branch") {
      s.window = "A5";
      Object.assign(s.config.content.definitions[creature]!, {
        abilities: [{ id: "retry" as AbilitySlotId, name: "Retry", script: "reroll" }],
      });
    }
    // A missing yield must fail promptly, not hang the test runner.
    const guard = vi
      .spyOn(boardOps, "interrupt")
      .mockReturnValueOnce(false)
      .mockImplementation(() => {
        throw Error("advanced a suspended effect");
      });
    try {
      resolve(tx);
    } finally {
      guard.mockRestore();
    }
    expect(frame.stepIndex).toBe(node.kind === "behavior" && node.id === "verify.pause" ? 1 : 0);
    if (node.kind === "coins" || node.kind === "random_branch")
      expect(s.progress.task).toEqual({ kind: "reroll" });
    else if (node.kind === "behavior" && node.id === "verify.pause")
      expect(s.next.type).toBe("auto_continue");
    else expect(s.next.type).toBe("decision");
  });
  it.each([
    [
      { kind: "behavior", id: "bench.reduce", params: { side: "opponent", remaining: 0 } },
      "bench-B-8-0",
    ],
    [{ kind: "switch_active", side: "opponent", chooser: "opponent", target: "bench" }, "B-8-1"],
  ] as const)("uses the answering opponent's prompt sequence for %j", (node, ref) => {
    const { tx, s, frame } = fixture(node);
    Object.assign(s, { behaviors: DEFAULT_RULE_SCRIPTS });
    boardOps.placeOnBench(tx, "B", b(1));
    s.players.B.active = s.players.B.bench.shift()!;
    boardOps.placeOnBench(tx, "B", b(3));
    s.observerPromptSeq.A = 3;
    s.observerPromptSeq.B = 7;
    expect(effectPrompt(s, true)).toMatchObject({ seat: "B", generation: 8, options: [ref] });
    resolve(tx);
    expect(frame.actor).toBe("B");
    expect(s.observerPromptSeq).toMatchObject({ A: 3, B: 8 });
    expect(effectPrompt(s)).toMatchObject({ seat: "B", generation: 8, options: [ref] });
  });
});

describe("private cross-step selection", () => {
  it("validates a deck Energy plan and clears it after attachment", () => {
    const { tx, s, frame } = fixture({ kind: "attach_deck_energy", max: 2 });
    s.players.A.deck = [a(0)];
    attachmentOps.prepareEnergy(tx, [a(0)], "attach_deck_energy");
    expect(frame.stepState).toEqual({ kind: "attach_deck_energy", cards: [a(0)], next: 0 });
    expect(validateStepState(s, frame)).toBe(true);
    frame.stepState = { kind: "attach_deck_energy", cards: [a(0), a(0)], next: 0 };
    expect(validateStepState(s, frame)).toBe(false);
    frame.stepState = { kind: "attach_deck_energy", cards: [a(0)], next: 1 };
    expect(validateStepState(s, frame)).toBe(false);
    frame.stepState = { kind: "attach_deck_energy", cards: [a(1)], next: 0 };
    expect(validateStepState(s, frame)).toBe(false);
    attachmentOps.prepareEnergy(tx, [a(0)], "attach_deck_energy");
    expect(attachmentOps.attachNextEnergy(tx, 0)).toEqual([a(0)]);
    expect(frame).not.toHaveProperty("stepState");
  });
  it("validates a multi-host effect Energy plan and source zone", () => {
    const { tx, s, frame } = fixture({
      kind: "attach_effect_energy",
      zone: "hand",
      target: "board",
      max: 2,
    });
    s.players.A.hand = [a(0)];
    attachmentOps.prepareEnergy(tx, [a(3), a(0)], "attach_effect_energy");
    frame.stepState = { kind: "attach_effect_energy", cards: [a(3), a(0)], next: 1 };
    expect(validateStepState(s, frame)).toBe(true);
    frame.stepState.next = 0;
    expect(validateStepState(s, frame)).toBe(false);
    frame.stepState = { kind: "attach_effect_energy", cards: [a(1)], next: 0 };
    expect(validateStepState(s, frame)).toBe(false);
    frame.stepState = { kind: "attach_deck_energy", cards: [a(0)], next: 0 };
    expect(validateStepState(s, frame)).toBe(false);
    attachmentOps.prepareEnergy(tx, [a(0)], "attach_effect_energy");
    expect(attachmentOps.attachNextEffectEnergy(tx, 1, "hand")).toEqual([a(0)]);
    expect(frame).not.toHaveProperty("stepState");
  });
  it("validates bench evolution plans including intermediate skipped choices", () => {
    const { tx, s, frame } = fixture({
      kind: "evolve_from_deck",
      target: "bench",
      ignoreTiming: true,
      max: 2,
    });
    const targets = s.players.A.bench.map((e) => e.id);
    expect(boardOps.selectEvolution(tx, [a(1), a(2)], true)).toBeUndefined();
    expect(frame.stepState).toEqual({ kind: "evolve_from_deck", targets, choices: [] });
    expect(validateStepState(s, frame)).toBe(true);
    boardOps.selectEvolution(tx, [], true);
    expect(validateStepState(s, frame)).toBe(true);
    frame.stepState = { kind: "evolve_from_deck", targets, choices: [a(0)] };
    expect(validateStepState(s, frame)).toBe(false);
    frame.stepState = {
      kind: "evolve_from_deck",
      targets: [targets[0]!, targets[0]!],
      choices: [],
    };
    expect(validateStepState(s, frame)).toBe(false);
    frame.stepState = { kind: "evolve_from_deck", targets, choices: [null, null] };
    expect(validateStepState(s, frame)).toBe(false);
  });
  function deckEvolutionFixture() {
    const { tx, s, frame } = fixture({ kind: "evolve_from_deck", trait: "GX" });
    const evolved = "evolution" as GameplayCardId;
    const base = config.content.definitions[creature]!;
    if (base.category !== "pokemon") throw Error("invalid fixture");
    s.config.content.definitions[evolved] = {
      ...base,
      gameplayId: evolved,
      definitionId: "evolved" as CardDefinitionId,
      name: "Evolution",
      category: "pokemon",
      basic: false,
      evolvesFrom: "Creature",
      ruleTags: ["GX"],
    };
    s.turn = 2;
    s.players.A.personalTurns = 2;
    return { tx, s, frame, evolved };
  }
  it("validates deck evolution plans and eligibility", () => {
    const { tx, s, frame } = deckEvolutionFixture();
    boardOps.planEvolution(tx, 0);
    expect(validateStepState(s, frame)).toBe(true);
    s.players.A.personalTurns = 1;
    expect(validateStepState(s, frame)).toBe(false);
    s.players.A.personalTurns = 2;
    frame.stepState = {
      kind: "evolve_from_deck",
      targets: s.players.A.bench.map((e) => e.id),
      choices: [],
    };
    expect(validateStepState(s, frame)).toBe(false);
  });
  it("preserves a bench arrival across a real deck evolution of the same Active", () => {
    const { tx, s, evolved } = deckEvolutionFixture();
    const p = s.players.A;
    p.active = p.bench.shift()!;
    s.config.content.prints["cn:3"] = { printId: "cn:3", gameplayId: evolved };
    const card = p.prizes.pop()!.card!;
    s.instances[card]!.printId = "cn:3";
    p.deck.push(card);
    boardOps.swap(tx, "A", 0, "bench", { source: "trainer" });
    const host = p.active;
    const sequence = s.progress.activeSince.A;
    boardOps.planEvolution(tx, 0);
    boardOps.selectEvolution(tx, [card], false);
    expect(p.active).toBe(host);
    expect(host.layers.at(-1)!.card).toBe(card);
    expect(host.movedToActiveTurn).toBe(s.turn);
    expect(s.progress.activeSince.A).toBeGreaterThan(sequence);
    expect(s.stats.evolutions).toBe(1);
  });
  it("validates a damaged counter source and opposing destination", () => {
    const { tx, s, frame } = fixture({ kind: "move_counters", max: 2 });
    const source = s.players.A.bench[0]!;
    source.damageCounters = 3;
    boardOps.placeOnBench(tx, "B", b(3));
    combatOps.selectTransferTarget(tx, 0);
    expect(validateStepState(s, frame)).toBe(true);
    combatOps.selectTransferTarget(tx, 0);
    expect(validateStepState(s, frame)).toBe(true);
    source.damageCounters = 0;
    expect(validateStepState(s, frame)).toBe(false);
    source.damageCounters = 3;
    frame.stepState = { kind: "move_counters", from: source.id, to: s.players.A.bench[1]!.id };
    expect(validateStepState(s, frame)).toBe(false);
  });
});
describe("handler-owned prompt metadata", () => {
  it.each([
    { kind: "attach_deck_energy", max: 2 },
    { kind: "attach_effect_energy", max: 2, target: "board", zone: "hand" },
  ] satisfies EffectNode[])("keeps selected $kind Energy private", (node) => {
    const { tx, s, frame } = fixture(node);
    if (node.kind !== "attach_deck_energy" && node.kind !== "attach_effect_energy")
      throw Error("invalid fixture");
    attachmentOps.prepareEnergy(tx, [a(0)], node.kind);
    const prompt = effectPrompt(s, true)!;
    expect(prompt.kind).toBe("select_target");
    expect(projectEffectPromptMeta(s, frame, prompt, "A")).toEqual({
      kind: "energy",
      energyPrint: "cn:1",
    });
    expect(projectEffectPromptMeta(s, frame, prompt, "B")).toBeUndefined();
    expect(
      projectEffectPromptMeta(s, frame, { ...prompt, kind: "select_cards" }, "A"),
    ).toBeUndefined();
    expect(projectEffectPromptMeta(s, frame, { ...prompt, reason: "other" }, "A")).toBeUndefined();
    frame.nodes[0] = { ...node, sameHost: true };
    attachmentOps.prepareEnergy(tx, [a(0), a(3)], node.kind);
    expect(projectEffectPromptMeta(s, frame, prompt, "A")).toBeUndefined();
    attachmentOps.prepareEnergy(tx, [a(0)], node.kind);
    expect(projectEffectPromptMeta(s, frame, prompt, "A")).toEqual({
      kind: "energy",
      energyPrint: "cn:1",
    });
    flowOps.prompt(tx, prompt);
    expect(project(s, { role: "player", seat: "A" })).toMatchObject({
      promptMeta: { energyPrint: "cn:1" },
    });
    expect(project(s, { role: "player", seat: "B" })).toMatchObject({ promptMeta: null });
    expect(project(s, { role: "spectator" })).toMatchObject({ promptMeta: null });
  });
  it("projects counter slots for target and count prompts", () => {
    const { tx, s, frame } = fixture({ kind: "move_counters", max: 3 });
    s.players.A.bench[1]!.damageCounters = 2;
    boardOps.placeOnBench(tx, "B", b(3));
    combatOps.selectTransferTarget(tx, 1);
    const target = effectPrompt(s, true)!;
    expect(projectEffectPromptMeta(s, frame, target, "A")).toEqual({
      kind: "transfer",
      transferFrom: 1,
    });
    combatOps.selectTransferTarget(tx, 0);
    const count = effectPrompt(s, true)!;
    expect(projectEffectPromptMeta(s, frame, count, "A")).toEqual({
      kind: "transfer",
      transferFrom: 1,
      transferTo: 0,
    });
    expect(projectEffectPromptMeta(s, frame, { ...count, reason: "other" }, "A")).toBeUndefined();
    expect(
      projectEffectPromptMeta(s, frame, { ...count, reason: "counter_source" }, "A"),
    ).toBeUndefined();
    flowOps.prompt(tx, count);
    expect(project(s, { role: "player", seat: "A" })).toMatchObject({
      promptMeta: { transferFrom: 1, transferTo: 0 },
    });
    expect(project(s, { role: "spectator" })).toMatchObject({ promptMeta: null });
  });
});
it.each([
  [
    { kind: "behavior", id: "resource.reveal_prize", params: { attribute: 3 } },
    "choose_option",
    { kind: "prize", prizeAction: "reveal" },
    { prizeAction: "reveal" },
  ],
  [
    { kind: "behavior", id: "prize.energy" },
    "choose_option",
    { kind: "prize", prizeAction: "discard" },
    { prizeAction: "discard" },
  ],
  [
    { kind: "behavior", id: "prize.energy" },
    "select_target",
    { kind: "reason", reason: "attach_prize_energy" },
    { reason: "attach_prize_energy", targetSeat: "A" },
  ],
] as const)(
  "projects prize and reason metadata without leaking the internal discriminant",
  (node, kind, internal, wire) => {
    const { tx, s, frame } = fixture(node);
    const prompt: PlayerPrompt = {
      kind,
      seat: "A",
      generation: 1,
      max: 1,
      options: [0],
      ...(kind === "select_target" ? { targetSeat: "A" as const } : {}),
    };
    expect(projectEffectPromptMeta(s, frame, prompt, "A")).toEqual(internal);
    flowOps.prompt(tx, prompt);
    expect(project(s, { role: "player", seat: "A" })).toMatchObject({ promptMeta: wire });
    expect(project(s, { role: "player", seat: "A" })).not.toMatchObject({
      promptMeta: { kind: expect.anything() },
    });
  },
);

it("same-host attachment plans require a single current form satisfying both filters on recovery", () => {
  const { s, frame } = fixture({
    kind: "attach_deck_energy",
    max: 2,
    sameHost: true,
    hostTrait: "V",
    hostPredicate: { kind: "hasTrait", value: "tera" },
  });
  s.players.A.deck = [a(0)];
  frame.stepState = { kind: "attach_deck_energy", cards: [a(0)], next: 0 };
  const def = s.config.content.definitions[creature]!;
  def.ruleTags = ["V"];
  expect(validateStepState(s, frame)).toBe(false);
  def.ruleTags = ["tera"];
  expect(validateStepState(s, frame)).toBe(false);
  def.ruleTags = ["V", "tera"];
  expect(validateStepState(s, frame)).toBe(true);
});

it.each([
  [{ kind: "draw_cards", count: 2 } as const, "optional_draw"],
  [{ kind: "switch_active", side: "self", target: "bench" } as const, "optional_effect"],
] as const)(
  "projects presentation-only optional reasons without mutating persisted prompts (%s)",
  (inner, expectedReason) => {
    const { tx, s } = fixture({ kind: "optional", nodes: [inner] });
    const prompt = effectPrompt(s, true)!;
    expect(prompt.kind).toBe("choose_option");
    expect(prompt.reason).toBeUndefined();
    flowOps.prompt(tx, prompt);
    expect(project(s, { role: "player", seat: "A" })).toMatchObject({
      prompt: { kind: "choose_option" },
      promptMeta: { reason: expectedReason },
    });
    expect(project(s, { role: "player", seat: "B" })).toMatchObject({ promptMeta: null });
    expect(project(s, { role: "spectator" })).toMatchObject({ promptMeta: null });
  },
);
