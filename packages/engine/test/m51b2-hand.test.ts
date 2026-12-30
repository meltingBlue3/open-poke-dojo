import { boardOps, flowOps } from "../src/effects/operations.js";
import { expect, test } from "vitest";
import {
  type CardDefinition,
  type CardDefinitionId,
  type CardPredicate,
  type GameplayCardId,
  type MatchConfig,
} from "../src/index.js";
import { initial, fixtureTx, instanceId } from "./mutation-fixture.js";
import { effectPrompt, validEffectChoice } from "../src/choices/effect.js";
import { entryChoiceAllowed } from "../src/choices/branch-availability.js";
import { legalActions } from "../src/legality/queries.js";
import { getEffectHandler } from "../src/effects/handlers/registry.js";
import type { EffectNode } from "../src/resolution/frame.js";
import { other } from "../src/domain/content.js";
import { matchesCardPredicate } from "../src/domain/predicate.js";

const identity = (name: string) => ({
  name,
  definitionId: name as CardDefinitionId,
  gameplayId: name as GameplayCardId,
});
const pokemon = {
  ...identity("pokemon"),
  category: "pokemon",
  basic: true,
  hp: 250,
  retreat: 1,
  attribute: 2,
  weakness: null,
  resistance: null,
  attacks: [],
  abilities: [],
} satisfies CardDefinition;
const trainer = {
  ...identity("item"),
  category: "trainer",
  subtype: "item",
  requires: "none",
  effect: [],
} satisfies CardDefinition;
const tool = { ...trainer, ...identity("tool"), subtype: "pokemon_tool" } satisfies CardDefinition;
const stadium = { ...trainer, ...identity("stadium"), subtype: "stadium" } satisfies CardDefinition;
const energy = {
  ...identity("energy"),
  category: "energy",
  basic: true,
  provides: [2],
} satisfies CardDefinition;
const special = { ...energy, ...identity("special"), basic: false } satisfies CardDefinition;
const choice = {
  kind: "choose",
  onlyAvailable: true,
  branches: [
    [
      { kind: "move_hand", destination: "discard", min: 1, max: 3 },
      { kind: "draw_cards", count: { untilHand: 5 } },
    ],
    [
      {
        kind: "switch_active",
        side: "opponent",
        target: "bench",
        benchTraits: ["V", "VMAX", "VSTAR", "V-UNION"],
      },
    ],
  ],
} satisfies EffectNode;
const predicate = {
  kind: "any",
  predicates: [
    { kind: "subtype", value: "pokemon_tool" },
    { kind: "subtype", value: "stadium" },
    {
      kind: "all",
      predicates: [
        { kind: "category", value: "energy" },
        { kind: "basic", value: false },
      ],
    },
  ],
} satisfies CardPredicate;
const inspection = {
  kind: "inspect_hand",
  destination: "discard",
  predicate,
  max: 2,
} satisfies EffectNode;
const choiceTrainer = {
  ...trainer,
  ...identity("choice"),
  subtype: "supporter",
  effect: [choice],
} satisfies CardDefinition;
const inspectTrainer = {
  ...trainer,
  ...identity("inspect"),
  subtype: "supporter",
  effect: [inspection],
} satisfies CardDefinition;
const variants = (["V", "VMAX", "VSTAR", "V-UNION"] as const).map(
  (tag) =>
    ({
      ...pokemon,
      ...identity(tag),
      ruleTags: [tag],
    }) satisfies CardDefinition,
);
const defs = [
  pokemon,
  trainer,
  tool,
  stadium,
  energy,
  special,
  choiceTrainer,
  inspectTrainer,
  ...variants,
];
const config: MatchConfig = {
  matchId: "hand-primitives",
  rules: {
    version: "test",
    deckSize: 60,
    benchSize: 5,
    prizeCount: 6,
    copyLimit: 4,
    toolsAreItems: true,
  },
  content: {
    version: "test",
    prints: Object.fromEntries(
      defs.map((d, i) => ["cn:" + (i + 1), { printId: "cn:" + (i + 1), gameplayId: d.gameplayId }]),
    ),
    definitions: Object.fromEntries(defs.map((d) => [d.gameplayId, d])),
  },
  decks: {
    A: ["cn:1", "cn:7", "cn:8", "cn:5"],
    B: ["cn:1", "cn:2", "cn:3", "cn:4", "cn:5", "cn:6", "cn:9", "cn:10", "cn:11", "cn:12"],
  },
  random: { version: "xoshiro128ss-v1", seed: [1, 2, 3, 4] },
};
function fixture() {
  const s = initial(config);
  const tx = fixtureTx(s);
  for (const seat of ["A", "B"] as const) {
    const p = s.players[seat];
    boardOps.placeOnBench(tx, seat, p.deck.shift()!);
    p.active = p.bench.shift()!;
    p.hand = p.deck.splice(0);
    p.personalTurns = 2;
  }
  s.window = "M";
  s.turn = 3;
  s.next = { type: "action", seat: "A" };
  return { s, tx };
}
function hasTrainer(s: ReturnType<typeof fixture>["s"], print: string) {
  const p = s.players.A;
  const i = p.hand.findIndex((c) => s.instances[c]!.printId === print);
  return legalActions(s, "A").some(
    (a) => a.kind === "trainer" && a.cards[0] === ["A", p.epoch, i].join("-"),
  );
}
test("G18 filters printed subtype and special energy despite historical Tool-as-Item classification", () => {
  const { s, tx } = fixture();
  expect(matchesCardPredicate(tool, predicate)).toBe(true);
  expect(matchesCardPredicate(trainer, predicate)).toBe(false);
  expect(matchesCardPredicate(energy, predicate)).toBe(false);
  expect(matchesCardPredicate(special, predicate)).toBe(true);
  expect(hasTrainer(s, "cn:8")).toBe(true);
  flowOps.pushFrame(tx, [inspection], [], "M");
  const p = effectPrompt(s)!;
  expect(p.candidates?.map((c) => c.print)).toEqual([
    "cn:2",
    "cn:3",
    "cn:4",
    "cn:5",
    "cn:6",
    "cn:9",
    "cn:10",
    "cn:11",
    "cn:12",
  ]);
  expect(p.options).toEqual(
    p.candidates?.filter((c) => ["cn:3", "cn:4", "cn:6"].includes(c.print)).map((c) => c.searchRef),
  );
  expect(validEffectChoice(p, { kind: "select_cards", cards: [] })).toBe(true);
  expect(validEffectChoice(p, { kind: "select_cards", cards: p.options.map(String) })).toBe(false);
  expect(validEffectChoice(p, { kind: "select_cards", cards: [p.candidates![0]!.searchRef] })).toBe(
    false,
  );
  s.stack.pop();
  s.players.B.deck = s.players.B.hand.splice(0);
  expect(hasTrainer(s, "cn:8")).toBe(false);
  flowOps.pushFrame(tx, [inspection], [], "M");
  expect(effectPrompt(s)).toBeNull();
});
test("G20 counts only remaining hand, can discard when deck empty, and excludes active V", () => {
  const { s, tx } = fixture();
  const source = instanceId("A", 1);
  s.players.A.hand = [source];
  expect(hasTrainer(s, "cn:7")).toBe(false);
  expect(entryChoiceAllowed(s, "A", choice, source)).toBe(false);
  s.players.A.hand.push(instanceId("A", 3));
  expect(s.players.A.deck).toHaveLength(0);
  expect(hasTrainer(s, "cn:7")).toBe(true);
  s.players.A.hand.shift();
  flowOps.pushFrame(tx, [choice], [source], "M");
  expect(effectPrompt(s)?.options).toEqual([0]);
  expect(validEffectChoice(effectPrompt(s)!, { kind: "choose_option", option: 1 })).toBe(false);
  s.stack.pop();
  s.players.A.hand = [source];
  const rival = s.players[other("A")];
  const card = rival.hand.splice(
    rival.hand.findIndex((c) => s.instances[c]?.printId === "cn:9"),
    1,
  )[0]!;
  boardOps.placeOnBench(tx, "B", card);
  rival.active = rival.bench.shift()!;
  expect(hasTrainer(s, "cn:7")).toBe(false);
  for (const print of ["cn:10", "cn:11", "cn:12"]) {
    const next = rival.hand.splice(
      rival.hand.findIndex((c) => s.instances[c]?.printId === print),
      1,
    )[0]!;
    boardOps.placeOnBench(tx, "B", next);
  }
  expect(hasTrainer(s, "cn:7")).toBe(true);
  s.players.A.hand = [];
  flowOps.pushFrame(tx, [choice], [source], "M");
  expect(effectPrompt(s)?.options).toEqual([1]);
  expect(validEffectChoice(effectPrompt(s)!, { kind: "choose_option", option: 0 })).toBe(false);
  s.stack.pop();
  flowOps.pushFrame(tx, [choice.branches[1]![0]!], [source], "M");
  expect(effectPrompt(s)?.options).toHaveLength(3);
});
test("G20 retains fixed-count discard's all-remaining rule and clips ranged max", () => {
  const { s, tx } = fixture();
  const fixed = { kind: "move_hand", destination: "discard", count: 5 } satisfies EffectNode;
  flowOps.pushFrame(tx, [fixed], [], "M");
  expect(effectPrompt(s)).toMatchObject({ min: 3, max: 3, exact: 3 });
  s.stack.pop();
  const ranged = { kind: "move_hand", destination: "discard", min: 1, max: 5 } satisfies EffectNode;
  flowOps.pushFrame(tx, [ranged], [], "M");
  const p = effectPrompt(s)!;
  expect(p).toMatchObject({ min: 1, max: 3 });
  expect(p.exact).toBeUndefined();
  expect(validEffectChoice(p, { kind: "select_cards", cards: [] })).toBe(false);
  const selected = s.players.A.hand[0]!;
  const execute = getEffectHandler("move_hand").execute;
  execute(
    {
      tx,
      s,
      frame: s.stack.at(-1)!,
      seat: "A",
      prompt: p,
      answer: { kind: "select_cards", cards: [String(p.options[0])] },
      result(actualCount, extra) {
        return {
          actualCount,
          executed: actualCount > 0,
          visibleChange: actualCount > 0,
          blocked: false,
          ...extra,
        };
      },
      child() {
        throw Error("unexpected child");
      },
    },
    ranged,
  );
  expect(s.players.A.discard).toEqual([selected]);
  expect(s.players.A.hand).toHaveLength(2);
  expect(s.players.A.deck).toHaveLength(0);
});

test("G20 unsupported availability entry fails closed even for direct engine configs", () => {
  const { s, tx } = fixture();
  const unknown = {
    kind: "choose",
    onlyAvailable: true,
    branches: [[{ kind: "attach_deck_energy", max: 1 }]],
  } satisfies EffectNode;
  expect(entryChoiceAllowed(s, "A", unknown)).toBe(false);
  flowOps.pushFrame(tx, [unknown], [], "M");
  expect(effectPrompt(s)).toBeNull();
});
