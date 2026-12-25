import {
  advanceMatch,
  createMatch,
  handRefs,
  legalActions,
  withBehaviorSet,
  type AbilitySlotDefinition,
  type CardBehavior,
  type CardBehaviorSet,
  type CardDefinition,
  type CardDefinitionId,
  type Decision,
  type EffectNode,
  type GameplayCardId,
  type MatchConfig,
  type MatchState,
  type SeatId,
} from "@open-poke-dojo/engine";
import { cardAttribute, type CardCatalogEntry, type PresetDeck } from "@open-poke-dojo/cards";
import { input, permutation } from "./match.js";

export const privatePrint = 700005;
export const itemPrint = 3;
export const interactiveId = "m42-external-private-choice";
const format = "m42-test-only";
const identity = (name: string) => ({
  name,
  gameplayId: name as GameplayCardId,
  definitionId: name as CardDefinitionId,
});
const pokemon = {
  ...identity("M42 host"),
  category: "pokemon",
  basic: true,
  hp: 100,
  retreat: 1,
  attribute: 5,
  weakness: null,
  resistance: null,
  attacks: [{ id: "hit", name: "Hit", damage: 10, cost: [] }],
  abilities: [],
} satisfies CardDefinition;
const ability = (id: string): AbilitySlotDefinition => ({
  id: id as AbilitySlotDefinition["id"],
  name: id,
  behavior: id,
});

export function fixture(effect: EffectNode[], rewriteIds: string[] = []) {
  const defs: CardDefinition[] = [
    pokemon,
    { ...pokemon, ...identity("M42 rival"), abilities: rewriteIds.map(ability) },
    { ...identity("M42 item"), category: "trainer", subtype: "item", requires: "none", effect },
    { ...identity("M42 filler"), category: "energy", basic: true, provides: [5] },
    { ...identity("M42 hidden energy"), category: "energy", basic: true, provides: [4] },
  ];
  const entries = defs.map((d, i) => [i === 4 ? privatePrint : i + 1, d] as const);
  const deck = (head: number[]) => [...head, ...Array<number>(60 - head.length).fill(4)];
  const config: MatchConfig = {
    matchId: "m42-external-plugins",
    rules: {
      format,
      strictCombinationAdmission: true,
      version: "m42-test",
      deckSize: 60,
      benchSize: 5,
      prizeCount: 6,
      copyLimit: 4,
      firstTurn: { attack: true, supporter: false },
    },
    content: {
      version: "m42-test",
      definitions: Object.fromEntries(defs.map((d) => [d.gameplayId, d])),
      prints: Object.fromEntries(
        entries.map(([printId, d]) => [
          printId,
          { printId, gameplayId: d.gameplayId, formats: [format] },
        ]),
      ),
    },
    decks: { A: deck([1, itemPrint, ...Array<number>(12).fill(4), privatePrint]), B: deck([2]) },
    random: { version: "scripted-tape-v1", tape: [true, permutation(), permutation()] },
  };
  const catalog: Record<number, CardCatalogEntry> = Object.fromEntries(
    entries.map(([printId, d]) => [
      printId,
      {
        printId,
        gameplayId: d.gameplayId,
        name: d.name,
        category: d.category,
        ...(d.category === "trainer" ? {} : { attribute: cardAttribute(d)! }),
        formats: [format],
        ruleTags: [],
        setCode: "M42",
        collectorNumber: String(printId),
        accentHex: "#000000",
        attacksSummary: d.category === "pokemon" ? d.attacks.map((a) => ({ ...a, text: "" })) : [],
        abilitiesSummary:
          d.category === "pokemon" ? d.abilities.map((a) => ({ ...a, text: "" })) : [],
        ...(d.category === "pokemon" ? { hp: d.hp, retreat: d.retreat, stage: "basic" } : {}),
        ...(d.category === "trainer" ? { subtype: d.subtype, trainerText: "Test effect" } : {}),
      },
    ]),
  );
  const decks: PresetDeck[] = (["A", "B"] as const).map((seat) => ({
    id: seat,
    name: seat,
    format,
    accentHex: "#000000",
    cards: [...new Set(config.decks[seat])].map((printId) => ({
      printId,
      count: config.decks[seat].filter((id) => id === printId).length,
    })),
  }));
  return { config, catalog, decks };
}

function topPrint(s: MatchState, seat: SeatId) {
  const card = s.players[seat].deck[0];
  return card === undefined ? null : s.instances[card]!.printId;
}

// No closure counters or mutable cache: every decision depends only on the persisted JSON frame.
export const interactive: CardBehavior = {
  id: interactiveId,
  effectPrompt({ frame, base }) {
    if (!frame.stepState) return null;
    return { ...base, kind: "choose_option", options: [0, 1] };
  },
  effectExecute({ s, m, frame, seat, answer, result }) {
    if (!frame.stepState) {
      m.setStepState({ print: topPrint(s, seat) });
      return;
    }
    if (answer?.kind !== "choose_option") throw Error("missing choice");
    m.draw(seat, "effect", answer.option);
    m.complete(result(answer.option));
  },
  effectValidateStepState: (s, frame, data) =>
    Object.keys(data).length === 1 && data.print === topPrint(s, frame.controller),
  effectProjectPromptMeta(_s, frame, _prompt, seat) {
    if (seat !== frame.controller || frame.stepState?.kind !== "behavior") return;
    const print = frame.stepState.data.print;
    if (typeof print === "number") return { kind: "energy", energyPrint: print };
  },
};

// Composition order is observable in the draw count (not merely the registry keys).
export function rewriter(
  id: string,
  priority: number,
  transform: (count: number) => number,
): CardBehavior {
  return {
    id,
    priority,
    rewriteCard(_s, _seat, card) {
      if (card.category !== "trainer") return card;
      const next = JSON.parse(JSON.stringify(card)) as typeof card;
      const n = next.effect[0];
      if (n?.kind === "draw_cards" && typeof n.count === "number") n.count = transform(n.count);
      return next;
    },
  };
}

export function decisionInput(s: MatchState, seat: SeatId, decision: Decision) {
  return input(s, seat, { type: "decision", decision });
}

export function answer(s: MatchState, seat: SeatId, decision: Decision, set: CardBehaviorSet) {
  const result = advanceMatch(s, decisionInput(s, seat, decision), set);
  if (result.status !== "candidate") throw Error(result.status);
  return result.state;
}

export function open(config: MatchConfig, set: CardBehaviorSet) {
  const opening = createMatch(config, set);
  if (opening.status !== "candidate") throw Error(opening.status);
  let s = answer(opening.state, "A", { kind: "order", choice: "first" }, set);
  for (const seat of ["A", "B"] as const) {
    s = answer(s, seat, { kind: "placement", active: handRefs(s, seat)[0]!, bench: [] }, set);
  }
  return s;
}

export function play(s: MatchState, set: CardBehaviorSet) {
  const card = handRefs(s, "A")[
    s.players.A.hand.findIndex((id) => s.instances[id]!.printId === itemPrint)
  ]!;
  const action = { kind: "trainer", cards: [card] } as const;
  // legalActions does not itself accept a set; the public synchronous scope is its injection boundary.
  const actions = withBehaviorSet(set, () => legalActions(s, "A"));
  const selected = actions.find((a) => a.kind === action.kind && a.cards[0] === card);
  if (!selected) throw Error("external plugin trainer was not legal");
  const result = advanceMatch(s, input(s, "A", { type: "action", action: selected }), set);
  if (result.status !== "candidate") throw Error(result.status);
  return result.state;
}
