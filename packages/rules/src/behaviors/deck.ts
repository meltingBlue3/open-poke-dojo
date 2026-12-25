import {
  definition,
  type BehaviorParams,
  type BehaviorState,
  type CardBehavior,
  type SeatId,
} from "@open-poke-dojo/engine";

function discardPokemonNames(s: BehaviorState, seat: SeatId) {
  return [
    ...new Set(
      s.players[seat].discard.flatMap((id) => {
        const card = definition(s, id);
        return card.category === "pokemon" ? [card.name] : [];
      }),
    ),
  ];
}

export const searchSameNameAsDiscardPokemon: CardBehavior = {
  id: "rules.search-same-name-as-discard-pokemon",
  canExecuteEffect(s, seat) {
    return s.players[seat].deck.length > 0 && discardPokemonNames(s, seat).length > 0;
  },
  effectExecute({ s, seat, m, child, result }) {
    const names = discardPokemonNames(s, seat);
    if (!names.length || !s.players[seat].deck.length) {
      m.complete(result(0));
      return;
    }
    child([
      {
        kind: "search_deck",
        max: 1,
        allowZero: true,
        reveal: true,
        predicate: {
          kind: "all",
          predicates: [
            { kind: "category", value: "pokemon" },
            { kind: "any", predicates: names.map((value) => ({ kind: "name", value })) },
          ],
        },
      },
      { kind: "shuffle_deck" },
    ]);
  },
};

function discardLimit(s: BehaviorState, seat: SeatId, params?: BehaviorParams) {
  const max = params?.max;
  if (typeof max !== "number" || !Number.isSafeInteger(max) || max < 0)
    throw Error("invalid maximum discard count");
  return Math.min(max, s.players[seat].deck.length);
}

export const discardTopUpTo: CardBehavior = {
  id: "rules.discard-top-up-to",
  effectPrompt({ s, seat, base }, params) {
    const max = discardLimit(s, seat, params);
    return max
      ? {
          ...base,
          kind: "choose_option",
          reason: "discard_top_count",
          options: Array.from({ length: max + 1 }, (_, i) => i),
        }
      : null;
  },
  effectExecute({ s, seat, m, answer, result }, params) {
    const max = discardLimit(s, seat, params);
    if (!max) {
      m.complete(result(0));
      return;
    }
    if (answer?.kind !== "choose_option") throw Error("discard count required");
    m.complete(result(m.discardTop(seat, answer.option)));
  },
};
