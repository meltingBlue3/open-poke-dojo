import { expect, it } from "vitest";
import {
  clone,
  Energy,
  queryEffectiveMaxHP,
  readMatch,
  remainingPrizes,
  type CardDefinition,
} from "@open-poke-dojo/engine";
import { rulesPosition } from "../src/index.js";
import { validateStepState } from "../../engine/src/effects/handlers/registry.js";
import { basic, duel, identity, observers } from "./duel.js";

const ironHands: CardDefinition = basic("铁臂膀ex", {
  ruleTags: ["ex", "future"],
  hasRuleBox: true,
  prizes: 2,
  hp: 230,
  attribute: Energy.Lightning,
  weakness: { attribute: Energy.Fighting, factor: 2 },
  retreat: 4,
  attacks: [
    { id: "D1606", name: "臂膀压制", cost: [], damage: 160 },
    {
      id: "E0230",
      name: "多谢款待",
      cost: [],
      damage: 120,
      script: "rules.amp-you-very-much",
    },
  ],
});

const amulet: CardDefinition = {
  ...identity("诸岛巡礼之证"),
  category: "trainer",
  subtype: "pokemon_tool",
  requires: "none",
  script: "tool.island-challenge-amulet",
  effect: [],
};

const radiantAlakazam: CardDefinition = basic("光辉胡地", {
  ruleTags: ["radiant"],
  hasRuleBox: true,
  hp: 130,
  attribute: Energy.Psychic,
  weakness: { attribute: Energy.Darkness, factor: 2 },
  resistance: { attribute: Energy.Fighting, amount: 30 },
  retreat: 2,
  abilities: [
    {
      id: "F0605" as never,
      name: "伤痛汤匙",
      quota: "entity",
      activation: {
        trigger: "manual",
        effect: [{ kind: "behavior", id: "rules.painful-spoons" }],
      },
    },
  ],
  attacks: [
    {
      id: "E3545",
      name: "意志控制者",
      cost: [],
      damage: 0,
      damageExpr: {
        kind: "mul",
        factor: 20,
        expr: { kind: "hand_cards", scope: "opponent" },
      },
    },
  ],
});

it("Iron Hands ex Amp You Very Much grants +1 prize only on lethal attack damage", () => {
  const game = duel({
    A: [ironHands],
    B: [basic("小拉达", { hp: 80 }), basic("后备")],
    bench: { B: [1] },
  });
  game.act({ kind: "attack", attack: "E0230" });
  const prizePrompt = game.prompt("A");
  expect(prizePrompt).toMatchObject({ kind: "prize", exact: 2 });
  game.audit();
  game.decide("A", { kind: "prize", slots: [0, 1] });
  expect(remainingPrizes(game.s.players.A)).toBe(4);
  game.audit();
});

it("Island Challenge Amulet reduces GX/EX max HP by 100, knocks out over-damaged GX on attach, and composes with Amp You Very Much", () => {
  const tagTeamGx = basic("皮卡丘&捷克罗姆GX", {
    ruleTags: ["GX", "tag_team"],
    hasRuleBox: true,
    prizes: 3,
    hp: 210,
  });
  const svEx = basic("普通ex", {
    ruleTags: ["ex"],
    hasRuleBox: true,
    prizes: 2,
    hp: 210,
  });
  const game = duel({
    A: [ironHands],
    B: [tagTeamGx, svEx, amulet, amulet],
    bench: { B: [1] },
  });
  game.act({ kind: "pass" });
  // Attach to TAG TEAM GX (210 -> 110 HP) and to SV lowercase ex (unchanged 210 HP).
  game.act({ kind: "tool", card: game.hand(0), target: 0 });
  game.act({ kind: "tool", card: game.hand(0), target: 1 });
  const bound = rulesPosition(game.s, game.scripts);
  expect(queryEffectiveMaxHP(bound, game.s.players.B.active!)).toBe(110);
  expect(queryEffectiveMaxHP(bound, game.s.players.B.bench[0]!)).toBe(210);
  game.act({ kind: "pass" });

  // Amp You Very Much (120 dmg >= 110 HP): 3 base + 1 Amp - 1 Amulet = 3 prizes!
  game.act({ kind: "attack", attack: "E0230" });
  expect(game.prompt("A")).toMatchObject({ kind: "prize", exact: 3 });
  game.audit();
  game.decide("A", { kind: "prize", slots: [0, 1, 2] });
  expect(remainingPrizes(game.s.players.A)).toBe(3);

  // Attaching Island Challenge Amulet to an already-damaged GX (>= maxHP - 100) triggers immediate non-attack KO (no -1 prize reduction).
  const selfKo = duel({
    A: [basic("满伤GX", { ruleTags: ["GX"], hasRuleBox: true, prizes: 2, hp: 180 }), amulet, svEx],
    B: [basic("对手", { attacks: [{ id: "poke", name: "Poke", cost: [], damage: 90 }] })],
    bench: { A: [2] },
  });
  selfKo.act({ kind: "pass" });
  selfKo.act({ kind: "attack", attack: "poke" });
  expect(selfKo.s.players.A.active!.damageCounters).toBe(9);
  selfKo.act({ kind: "tool", card: selfKo.hand(0), target: 0 });
  expect(selfKo.prompt("B")).toMatchObject({ kind: "prize", exact: 2 });
  selfKo.audit();
});

it("Radiant Alakazam Painful Spoons walks 3 prompts, validates stepState, respects ability protection, and enforces once-per-turn", () => {
  const mistEnergy: CardDefinition = {
    ...identity("薄雾能量"),
    category: "energy",
    basic: false,
    energyProfile: { units: [[Energy.Colorless]], protectAbilities: true },
  };
  const game = duel({
    A: [
      basic("先手削血", { attacks: [{ id: "chip", name: "Chip", cost: [], damage: 30 }] }),
      radiantAlakazam,
    ],
    B: [
      basic("受创前排", { hp: 120 }),
      basic("普通后排", { hp: 90 }),
      basic("护盾后排"),
      mistEnergy,
    ],
    bench: { A: [1], B: [1, 2] },
  });

  // Unavailable when opponent has no damage counters.
  expect(game.actions().some((a) => a.kind === "ability")).toBe(false);
  game.act({ kind: "attack", attack: "chip" });
  game.act({ kind: "pass" });
  expect(game.s.players.B.active!.damageCounters).toBe(3);

  // Step 0 -> Step 1: choose damaged opponent source from benched Radiant Alakazam.
  game.act({ kind: "ability", target: 1, slot: "F0605" });
  const sourcePrompt = game.prompt("A");
  expect(sourcePrompt).toMatchObject({
    kind: "select_target",
    targetSeat: "B",
    reason: "move_counter_source",
  });
  expect(sourcePrompt.options).toHaveLength(1);
  game.audit();

  // Step 1 -> Step 2: choose distinct opponent destination, with transferFrom projected to UI.
  game.decide("A", { kind: "select_target", target: String(sourcePrompt.options[0]) });
  const targetPrompt = game.prompt("A");
  expect(targetPrompt).toMatchObject({
    kind: "select_target",
    targetSeat: "B",
    reason: "move_counter_target",
  });
  expect(targetPrompt.options).toHaveLength(2);
  expect(readMatch(game.s, observers[0], game.scripts)).toMatchObject({
    promptMeta: { transferFrom: 0 },
  });
  game.audit();

  // Tampered stepState is rejected by effectValidateStepState.
  const tampered = clone(game.s);
  tampered.stack.at(-1)!.stepState = {
    kind: "behavior",
    id: "rules.painful-spoons",
    data: { fromId: game.s.players.B.active!.id, toId: game.s.players.B.active!.id },
  };
  expect(validateStepState({ ...tampered, behaviors: game.scripts }, tampered.stack.at(-1)!)).toBe(
    false,
  );

  // Step 2 -> Step 3: choose counter amount (1 or 2).
  game.decide("A", { kind: "select_target", target: String(targetPrompt.options[0]) });
  const countPrompt = game.prompt("A");
  expect(countPrompt).toMatchObject({
    kind: "choose_option",
    reason: "counter_amount",
    options: [1, 2],
  });
  game.audit();

  game.decide("A", { kind: "choose_option", option: 2 });
  expect(game.s.players.B.active!.damageCounters).toBe(1);
  expect(game.s.players.B.bench[0]!.damageCounters).toBe(2);
  // Quota used for this turn.
  expect(game.actions().some((a) => a.kind === "ability")).toBe(false);
  game.audit();

  // Next turn: moving the remaining 1 counter onto an ability-protected target removes 1 from source and blocks placement.
  game.act({ kind: "pass" });
  game.act({ kind: "attach", card: game.hand(0), target: 2 });
  game.act({ kind: "pass" });
  game.act({ kind: "ability", target: 1, slot: "F0605" });
  const src2 = game.prompt("A");
  game.decide("A", { kind: "select_target", target: String(src2.options[0]) });
  const dst2 = game.prompt("A");
  // Options: [bench 0, bench 1 (protected)]. Pick protected bench 1; only 1 counter remains on active so Step 3 is skipped automatically.
  game.decide("A", { kind: "select_target", target: String(dst2.options[1]) });
  expect(game.s.players.B.active!.damageCounters).toBe(0);
  expect(game.s.players.B.bench[1]!.damageCounters).toBe(0);
  expect(game.s.events.findLast((e) => e.type === "damageCountersRemoved")).toMatchObject({
    count: 1,
  });
  expect(game.s.events.findLast((e) => e.type === "effectBlocked")).toMatchObject({ count: 1 });
  game.audit();
});
