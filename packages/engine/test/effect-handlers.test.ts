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

  it("registers formerly legacy effects and extracts individual node kinds", () => {
    expect(getEffectHandler("attach_deck_energy").kind).toBe("attach_deck_energy");
    expect(getEffectHandler("evolve_bench").kind).toBe("evolve_bench");
    expect(getEffectHandler("move_counters").kind).toBe("move_counters");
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

  it("rejects private state for a registered handler without a validator or another registered handler without a validator", () => {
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
    const { s, tx, frame } = fixture(node, node);
    zonesOps.inspectOpponent(tx, 0);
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
    flowOps.expandStep(tx, [{ kind: "heal_bench", count: 1 }]);
    expect(frame.stepIndex).toBe(0);
    expect(frame.nodes[0]).toEqual({ kind: "heal_bench", count: 1 });
    expect(frame).not.toHaveProperty("stepState");
    expect(validateStepState(s, frame)).toBe(true);
  });
});

describe("effect handler dispatch", () => {
  it("registers all 94 effect kinds", () => {
    const migrated = [
      "behavior",
      "attach_deck_energy",
      "attach_effect_energy",
      "evolve_bench",
      "evolve_from_deck",
      "move_counters",
      "move_counters_from_each",

      "additional_discard",
      "allocate_damage_counters",
      "attach_discard",
      "attach_hand_energy",
      "batch",
      "bench_from_discard",
      "bench_opponent_hand_basics",
      "borrow",
      "capture_search",
      "choose_one",
      "choose_order",
      "clear_conditions",
      "clear_poison",
      "coins",
      "condition",
      "conditional",
      "delayed_knockout",
      "dependent",
      "designate",
      "detach",
      "devolve",
      "discard_all_self_energy",
      "discard_attached_energy",
      "discard_bench_to",
      "discard_energy",
      "discard_energy_units",
      "discard_hand",
      "discard_hand_cards",
      "discard_opponent_energy",
      "discard_prize_attach_energy",
      "discard_recovery",
      "discard_source",
      "discard_top",
      "draw_cards",
      "end_requirement",
      "exchange_prize",
      "extra_turn",
      "for_each",
      "force_tails",
      "gx_survival",
      "hand_play_lock",
      "heal",
      "heal_all",
      "heal_bench",
      "heal_team",
      "inspect_discard_opponent_hand",
      "inspect_discard_opponent_supporters",
      "knock_out_opponent",
      "knock_out_source",
      "lock_attack",
      "look_top",
      "modifier",
      "move_basic_energy",
      "optional",
      "pause",
      "pay_discard_cost",
      "pay_lost_zone_cost",
      "place_counter",
      "prize_swap",
      "random_branch",
      "recover_discard",
      "remove_field_card",
      "repeat",
      "reset_prizes",
      "restore_prizes",
      "return_bench",
      "return_hand",
      "return_hand_card",
      "return_opponent",
      "return_pokemon",
      "return_source_with_attachments",
      "reveal_shuffle",
      "rps",
      "search_deck",
      "select_attack_resource",
      "select_cards",
      "select_target",
      "sequence",
      "shuffle_deck",
      "shuffle_opponent_hand_card",
      "shuffle_opponent_hand_cards",
      "shuffle_source",
      "swap_hand_deck_top",
      "switch_active",
      "trainer_hand_lock",
      "trainer_lock",
      "transfer_energy",
    ] as const;
    expectTypeOf<(typeof migrated)[number]>().toEqualTypeOf<EffectNode["kind"]>();
    expect(new Set(migrated).size).toBe(94);
    for (const kind of migrated) expect(getEffectHandler(kind).kind).toBe(kind);
    expect(() => getEffectHandler("unknown" as EffectNode["kind"])).toThrow(
      "unregistered effect handler: unknown",
    );
  });
  it.each([
    { kind: "pause" },
    { kind: "rps", reward: "draw" },
    { kind: "coins", count: 1 },
    { kind: "random_branch", heads: [], tails: [] },
    { kind: "designate" },
    { kind: "borrow", from: "rival_hand" },
    { kind: "discard_energy" },
  ] satisfies EffectNode[])("stops resolution on a suspended $kind", (node) => {
    const { tx, s, frame } = fixture(node, { kind: "shuffle_deck" });
    s.config.rules.granular = true;
    if (node.kind === "discard_energy") s.players.A.active = s.players.A.bench.shift()!;
    if (node.kind === "coins" || node.kind === "random_branch") {
      s.window = "A5";
      Object.assign(s.config.content.definitions[creature]!, {
        abilities: [{ id: "retry" as AbilitySlotId, name: "Retry", rule: "reroll" }],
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
    expect(frame.stepIndex).toBe(node.kind === "pause" ? 1 : 0);
    if (node.kind === "coins" || node.kind === "random_branch")
      expect(s.progress.task).toEqual({ kind: "reroll" });
    else if (node.kind === "pause") expect(s.next.type).toBe("auto_continue");
    else expect(s.next.type).toBe("decision");
  });
  it.each([
    [{ kind: "discard_bench_to", side: "opponent", remaining: 0 }, "bench-B-8-0"],
    [{ kind: "switch_active", side: "opponent", chooser: "opponent", target: "bench" }, "B-8-1"],
  ] as const)("uses the answering opponent's prompt sequence for %j", (node, ref) => {
    const { tx, s, frame } = fixture(node);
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
    const { tx, s, frame } = fixture({ kind: "evolve_bench", max: 2 });
    const targets = s.players.A.bench.map((e) => e.id);
    expect(boardOps.selectEvolution(tx, [a(1), a(2)], "evolve_bench")).toBeUndefined();
    expect(frame.stepState).toEqual({ kind: "evolve_bench", targets, choices: [] });
    expect(validateStepState(s, frame)).toBe(true);
    boardOps.selectEvolution(tx, [], "evolve_bench");
    expect(validateStepState(s, frame)).toBe(true);
    frame.stepState = { kind: "evolve_bench", targets, choices: [a(0)] };
    expect(validateStepState(s, frame)).toBe(false);
    frame.stepState = { kind: "evolve_bench", targets: [targets[0]!, targets[0]!], choices: [] };
    expect(validateStepState(s, frame)).toBe(false);
    frame.stepState = { kind: "evolve_bench", targets, choices: [null, null] };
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
    s.config.content.prints[3] = { printId: 3, gameplayId: evolved };
    const card = p.prizes.pop()!.card!;
    s.instances[card]!.printId = 3;
    p.deck.push(card);
    boardOps.swap(tx, "A", 0, "bench", { source: "trainer" });
    const host = p.active;
    const sequence = s.progress.activeSince.A;
    boardOps.planEvolution(tx, 0);
    boardOps.selectEvolution(tx, [card], "evolve_from_deck");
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
      energyPrint: 1,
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
      energyPrint: 1,
    });
    flowOps.prompt(tx, prompt);
    expect(project(s, { role: "player", seat: "A" })).toMatchObject({
      promptMeta: { energyPrint: 1 },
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
    { kind: "select_attack_resource", mode: "reveal_prize", attribute: 3 },
    "choose_option",
    { kind: "prize", prizeAction: "reveal" },
    { prizeAction: "reveal" },
  ],
  [
    { kind: "discard_prize_attach_energy" },
    "choose_option",
    { kind: "prize", prizeAction: "discard" },
    { prizeAction: "discard" },
  ],
  [
    { kind: "discard_prize_attach_energy" },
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
