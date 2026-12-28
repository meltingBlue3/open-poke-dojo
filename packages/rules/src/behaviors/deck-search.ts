import {
  board,
  definition,
  other,
  pokemon,
  type CardInstanceId,
  type CardScript,
  type ScriptState,
  type SeatId,
} from "@open-poke-dojo/engine";

function basic(s: ScriptState, id: CardInstanceId) {
  const card = definition(s, id);
  return card.category === "pokemon" && card.basic;
}

function searchable(s: ScriptState, id: CardInstanceId) {
  const card = definition(s, id);
  return card.category === "pokemon" && (card.basic || card.stage !== "vunion");
}

const brock: CardScript = {
  id: "rules.brocks-scouting",
  effectPrompt({ s, seat, frame, prompt }) {
    const first = frame.stepState?.kind === "behavior" ? frame.stepState.data.first : undefined;
    return prompt.selectCards({
      seat,
      zone: "deck",
      min: 0,
      max: 1,
      reason: "search_deck",
      revealAllToActor: true,
      confirmEmpty: true,
      filter: (id) => (first === undefined ? searchable(s, id) : id !== first && basic(s, id)),
    });
  },
  effectExecute({ s, seat, frame, answer, ops, result }) {
    const deck = s.players[seat].deck;
    const state = frame.stepState;
    const first =
      state?.kind === "behavior" ? deck.find((id) => id === state.data.first) : undefined;
    const pick = answer?.kind === "cards" ? answer.cards[0] : undefined;
    if (!first && pick && basic(s, pick) && deck.some((id) => id !== pick && basic(s, id)))
      return ops.flow.setStepState({ stage: "second_basic", first: pick });
    const cards = [...(first ? [first] : []), ...(pick ? [pick] : [])];
    const moved = ops.zones.move({ seat, from: "deck", to: "hand", cards, reveal: "public" });
    ops.flow.shuffle(seat, "deck");
    ops.flow.complete(result(moved));
  },
  effectValidateStepState(s, frame, data) {
    const deck = s.players[frame.controller].deck;
    const first = deck.find((id) => id === data.first);
    return (
      data.stage === "second_basic" &&
      Object.keys(data).length === 2 &&
      !!first &&
      basic(s, first) &&
      deck.some((id) => id !== first && basic(s, id))
    );
  },
};

const lucky: CardScript = {
  id: "w2.student",
  effectExecute({ s, seat, ops, frame }) {
    const source = frame.sourceCards[0]!;
    const count = s.players[seat].discard.filter(
      (c) => c !== source && definition(s, c).name === definition(s, source).name,
    ).length;
    ops.flow.pushSubFrame([
      { kind: "search_deck", max: 1 + count, filter: "no_rule_pokemon", reveal: true },
      { kind: "shuffle_deck" },
    ]);
  },
};

const matchReturned: CardScript = {
  id: "w2.match-returned",
  effectExecute({ ops, frame, result }) {
    const n = frame.locals[0]?.actualCount ?? 0;
    if (n)
      ops.flow.pushSubFrame([{ kind: "search_deck", max: n, filter: "pokemon", reveal: true }]);
    else ops.flow.complete(result(0));
  },
};

const store: CardScript = {
  id: "w3.store",
  canExecuteEffect: (s, seat) => s.players[seat].deck.length > 0,
  effectExecute: ({ ops }) =>
    ops.flow.pushSubFrame([
      {
        kind: "search_deck",
        max: 1,
        predicate: { kind: "subtype", value: "pokemon_tool" },
        allowZero: true,
        reveal: true,
      },
      { kind: "shuffle_deck" },
    ]),
};

const receiver: CardScript = {
  id: "std.rocket-transceiver",
  effectPrompt: ({ seat, prompt, s }) =>
    prompt.selectCards({
      seat,
      zone: "deck",
      reason: "supporter",
      min: 0,
      max: 1,
      revealAllToActor: true,
      confirmEmpty: true,
      filter(id) {
        const card = definition(s, id);
        return (
          card.category === "trainer" &&
          card.subtype === "supporter" &&
          card.name.includes("火箭队")
        );
      },
    }),
  effectExecute({ seat, answer, ops, result }) {
    const cards = answer?.kind === "cards" ? answer.cards : [];
    ops.flow.complete(
      result(ops.zones.move({ seat, from: "deck", to: "hand", cards, reveal: "public" })),
    );
  },
};

// Resolve against the immediately preceding two-coin group, including replacements.
const drone: CardScript = {
  id: "std.delivery-drone",
  effectExecute({ s, frame, ops, result }) {
    const previous = frame.nodes[frame.stepIndex - 1];
    const flips = s.progress.pendingCoin?.rounds.at(-1)?.flips;
    if (previous?.kind !== "coins" || previous.count !== 2 || flips?.length !== 2)
      throw Error("expected two delivery flips");
    if (flips.every((flip) => flip.adopted))
      ops.flow.pushSubFrame([{ kind: "search_deck", max: 1 }, { kind: "shuffle_deck" }]);
    else ops.flow.complete(result(0));
  },
};

type Eligible = (s: ScriptState, seat: SeatId, card: CardInstanceId) => boolean;
function search(id: string, cap: number, eligible: Eligible, needsOpponent = false): CardScript {
  return {
    id,
    canExecuteEffect: (s, seat) =>
      s.players[seat].deck.length > 0 &&
      (!needsOpponent || board(s.players[other(seat)]).length > 0),
    effectPrompt: ({ s, seat, prompt }) =>
      prompt.selectCards({
        seat,
        zone: "deck",
        min: 0,
        max: cap,
        revealAllToActor: true,
        confirmEmpty: true,
        reason: "search_deck",
        filter: (c) => eligible(s, seat, c),
      }),
    effectExecute({ seat, answer, ops, result }) {
      const cards = answer?.kind === "cards" ? answer.cards : [];
      const moved = ops.zones.move({ seat, from: "deck", to: "hand", cards, reveal: "public" });
      ops.flow.shuffle(seat);
      ops.flow.complete(result(moved));
    },
  };
}
const machine = search("std.search-technical-machines", 3, (s, _, c) => {
  const d = definition(s, c);
  return d.category === "trainer" && d.subtype === "pokemon_tool" && d.name.includes("招式学习器");
});
const buddy = search(
  "std.search-opposing-name",
  1,
  (s, seat, c) => {
    const d = definition(s, c);
    return (
      d.category === "pokemon" &&
      board(s.players[other(seat)]).some((h) => pokemon(s, h).name === d.name)
    );
  },
  true,
);

export const deckSearchScripts: readonly CardScript[] = [
  brock,
  lucky,
  matchReturned,
  store,
  receiver,
  drone,
  machine,
  buddy,
];
