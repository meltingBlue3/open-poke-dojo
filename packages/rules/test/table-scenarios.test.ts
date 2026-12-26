import { expect, test } from "vitest";
import {
  Energy,
  queryEffectiveMaxHP,
  remainingPrizes,
  type CardDefinition,
} from "@open-poke-dojo/engine";
import { rulesPosition } from "../src/index.js";
import { basic, identity, slot } from "./duel.js";
import { runCardScenario, type CardScenarioSpec } from "./table-scenarios.js";

const boomerangEnergy: CardDefinition = {
  ...identity("回力镖能量"),
  category: "energy",
  basic: false,
  energyProfile: { units: [[Energy.Colorless]] },
  script: "energy.boomerang",
};

const giftEnergy: CardDefinition = {
  ...identity("馈赠能量"),
  category: "energy",
  basic: false,
  energyProfile: { units: [[Energy.Colorless]] },
  script: "energy.gift",
};

const focusSash: CardDefinition = {
  ...identity("幸存锻炼器"),
  category: "trainer",
  subtype: "pokemon_tool",
  requires: "none",
  script: "tool.survive",
  effect: [],
};

const islandAmulet: CardDefinition = {
  ...identity("诸岛巡礼之证"),
  category: "trainer",
  subtype: "pokemon_tool",
  requires: "none",
  script: "tool.island-challenge-amulet",
  effect: [],
};

const scenarios: readonly CardScenarioSpec[] = [
  {
    name: "Boomerang Energy reattaches at A5 after attack discard cost",
    A: [
      basic("丢能打手", {
        attacks: [
          {
            id: "spin",
            name: "Spin",
            cost: [Energy.Colorless],
            damage: 40,
            a5Effect: [{ kind: "discard_attached_energy", target: "active", count: 1 }],
          },
        ],
      }),
      boomerangEnergy,
    ],
    B: [basic("沙包", { hp: 120 })],
    steps: [
      { handAct: (hand) => ({ kind: "attach", card: hand(0), target: 0 }) },
      { act: { kind: "attack", attack: "spin" } },
      {
        check: (s) => {
          expect(s.players.A.active!.attachments).toHaveLength(1);
          expect(s.players.A.discard).toHaveLength(0);
          expect(s.players.B.active!.damageCounters).toBe(4);
        },
      },
    ],
  },
  {
    name: "Gift Energy draws up to 7 cards on opponent attack-damage KO before Prize selection",
    A: [
      basic("强攻手", {
        attacks: [{ id: "smash", name: "Smash", cost: [], damage: 100 }],
      }),
    ],
    B: [basic("前排牺牲者", { hp: 70 }), basic("后备"), giftEnergy],
    bench: { B: [1] },
    steps: [
      { act: { kind: "pass" } },
      { handAct: (hand) => ({ kind: "attach", card: hand(0), target: 0 }) },
      { act: { kind: "pass" } },
      { act: { kind: "attack", attack: "smash" } },
      {
        check: (s) => {
          expect(s.players.B.hand).toHaveLength(7);
        },
      },
      { decide: ["A", { kind: "prize", slot: 0 }] },
      { decide: ["B", { kind: "promote", bench: 0 }] },
    ],
  },
  {
    name: "Survival Tool leaves full-HP defender at 10 HP and discards itself under granular checkpoints",
    granular: true,
    A: [
      basic("重锤", {
        attacks: [{ id: "drop", name: "Drop", cost: [], damage: 180 }],
      }),
    ],
    B: [basic("满血格斗家", { hp: 100 }), focusSash],
    steps: [
      { act: { kind: "pass" } },
      { handAct: (hand) => ({ kind: "tool", card: hand(0), target: 0 }) },
      { act: { kind: "pass" } },
      { act: { kind: "attack", attack: "drop" } },
      {
        check: (s) => {
          expect(s.players.B.active!.damageCounters).toBe(9);
          expect(s.players.B.active!.attachments).toHaveLength(0);
          expect(s.players.B.discard).toHaveLength(1);
        },
      },
    ],
  },
  {
    name: "Psychic Embrace generic card_action attaches discard energy, adds 2 counters, and blocks lethal self-KO",
    A: [
      basic("沙奈朵ex", {
        hp: 50,
        abilities: [slot("embrace")],
      }),
      {
        ...identity("弃手道具"),
        category: "trainer",
        subtype: "item",
        requires: "none",
        effect: [{ kind: "pay_discard_cost", count: 2, filter: "energy" }],
      },
    ],
    B: [basic("对手")],
    steps: [
      { handAct: (hand) => ({ kind: "trainer", cards: [hand(0)] }) },
      {
        promptDecide: [
          "A",
          (p) => ({ kind: "select_cards", cards: [String(p.options[0]), String(p.options[1])] }),
        ],
      },
      {
        handAct: (_hand, game) => game.actions().find((a) => a.kind === "card_action")!,
      },
      {
        handAct: (_hand, game) => game.actions().find((a) => a.kind === "card_action")!,
      },
      {
        check: (s, game) => {
          expect(s.players.A.active!.damageCounters).toBe(4);
          expect(s.players.A.active!.attachments).toHaveLength(2);
          // 10 HP remaining -> third Embrace would be lethal and is excluded from legalActions.
          expect(game.actions().some((a) => a.kind === "card_action")).toBe(false);
        },
      },
    ],
  },
  {
    name: "Iron Hands ex Amp You Very Much and Island Challenge Amulet cancel out on TAG TEAM GX",
    A: [
      basic("铁臂膀ex", {
        attacks: [
          {
            id: "amp",
            name: "多谢款待",
            cost: [],
            damage: 120,
            script: "rules.amp-you-very-much",
          },
        ],
      }),
    ],
    B: [
      basic("三奖GX", { ruleTags: ["GX", "tag_team"], hasRuleBox: true, prizes: 3, hp: 200 }),
      basic("替补"),
      islandAmulet,
    ],
    bench: { B: [1] },
    steps: [
      { act: { kind: "pass" } },
      { handAct: (hand) => ({ kind: "tool", card: hand(0), target: 0 }) },
      {
        check: (s, game) => {
          expect(queryEffectiveMaxHP(rulesPosition(s, game.scripts), s.players.B.active!)).toBe(
            100,
          );
        },
      },
      { act: { kind: "pass" } },
      { act: { kind: "attack", attack: "amp" } },
      { decide: ["A", { kind: "prize", slots: [0, 1, 2] }] },
      { decide: ["B", { kind: "promote", bench: 0 }] },
      {
        check: (s) => {
          expect(remainingPrizes(s.players.A)).toBe(3);
        },
      },
    ],
  },
];

test.each(scenarios)("$name", (spec) => {
  runCardScenario(spec);
});
