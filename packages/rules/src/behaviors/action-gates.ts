import { board, definition, other, type CardScript } from "@open-poke-dojo/engine";
import { basicType, hasEnergy } from "./energy-filters.js";

// These checks use public information only; the following declarative step resolves normally.
function prerequisite(
  id: string,
  canExecuteEffect: NonNullable<CardScript["canExecuteEffect"]>,
): CardScript {
  return {
    id,
    canExecuteEffect,
    effectExecute({ ops, result }) {
      ops.flow.complete(result(0));
    },
  };
}

const rivalEnergy = prerequisite(
  "rules.require-opposing-active-energy",
  (s, seat) =>
    !!s.players[other(seat)].active?.attachments.some(
      (a) => a.role === "basic_energy" || a.role === "special_energy",
    ),
);

const sticker = prerequisite("rules.require-discard-basic-energy", (s, seat) =>
  s.players[seat].discard.some((id) => {
    const d = definition(s, id);
    return d.category === "energy" && d.basic;
  }),
);

type Check = NonNullable<CardScript["canExecuteEffect"]>;

const guard = (id: string, canExecuteEffect: Check): CardScript => ({
  id,
  canExecuteEffect,
  effectExecute: ({ ops, result }) => ops.flow.complete(result(0)),
});

const letter: Check = (s, seat) =>
  !!s.previousTurn &&
  s.previousTurn.turn === s.turn - 1 &&
  s.previousTurn.seat !== seat &&
  s.previousTurn.knockouts.some((k) => k.victimSeat === seat);

export const actionGateScripts: readonly CardScript[] = [
  rivalEnergy,
  sticker,
  guard("w2.require-rival-energy", (s, seat) => board(s.players[other(seat)]).some(hasEnergy)),
  guard(
    "w2.roark",
    (s, seat) =>
      !!s.players[seat].deck.length ||
      s.players[seat].discard.some((c) => basicType(s, c) !== undefined),
  ),
  {
    id: "w3.letter",
    canExecuteEffect: letter,
    effectExecute: ({ ops, result }) => ops.flow.complete(result(0)),
  },
];
