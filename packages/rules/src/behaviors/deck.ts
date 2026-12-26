import { integer, parameters } from "./parameters.js";
import {
  definition,
  type ScriptParams,
  type ScriptState,
  type CardScript,
  type SeatId,
} from "@open-poke-dojo/engine";

function discardPokemonNames(s: ScriptState, seat: SeatId) {
  return [
    ...new Set(
      s.players[seat].discard.flatMap((id) => {
        const card = definition(s, id);
        return card.category === "pokemon" ? [card.name] : [];
      }),
    ),
  ];
}

export const searchSameNameAsDiscardPokemon: CardScript = {
  id: "rules.search-same-name-as-discard-pokemon",
  canExecuteEffect(s, seat) {
    return s.players[seat].deck.length > 0 && discardPokemonNames(s, seat).length > 0;
  },
  effectExecute({ s, seat, ops, result }) {
    const names = discardPokemonNames(s, seat);
    if (!names.length || !s.players[seat].deck.length) {
      ops.flow.complete(result(0));
      return;
    }
    ops.flow.pushSubFrame([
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

function discardLimit(s: ScriptState, seat: SeatId, params?: ScriptParams) {
  const max = params?.max;
  if (typeof max !== "number" || !Number.isSafeInteger(max) || max < 0)
    throw Error("invalid maximum discard count");
  return Math.min(max, s.players[seat].deck.length);
}

export const discardTopUpTo: CardScript = {
  id: "rules.discard-top-up-to",
  validateParams: parameters({ max: integer(0, 60) }),
  effectPrompt({ s, seat, prompt }, params) {
    const max = discardLimit(s, seat, params);
    return max
      ? prompt.choose({
          reason: "discard_top_count",
          values: Array.from({ length: max + 1 }, (_, i) => i),
        })
      : null;
  },
  effectExecute({ s, seat, ops, answer, result }, params) {
    const max = discardLimit(s, seat, params);
    if (!max) {
      ops.flow.complete(result(0));
      return;
    }
    if (answer?.kind !== "option") throw Error("discard count required");
    ops.flow.complete(
      result(
        ops.zones.move({
          seat,
          from: "deck",
          to: "discard",
          cards: s.players[seat].deck.slice(0, answer.option),
        }),
      ),
    );
  },
};
