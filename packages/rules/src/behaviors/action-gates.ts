import {
  board,
  canAttachEnergy,
  definition,
  Energy,
  has,
  isSourceHost,
  lostOnLastOpponentTurn,
  other,
  pokemon,
  remainingPrizes,
  type CardScript,
} from "@open-poke-dojo/engine";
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

export const actionGateScripts: readonly CardScript[] = [
  prerequisite("std.require-nonempty-deck", (s, seat) => s.players[seat].deck.length > 0),
  prerequisite("std.require-opening-turn", (s, seat) => s.players[seat].personalTurns === 1),
  rivalEnergy,
  sticker,
  prerequisite("w2.require-rival-energy", (s, seat) =>
    board(s.players[other(seat)]).some(hasEnergy),
  ),
  prerequisite(
    "w2.roark",
    (s, seat) =>
      !!s.players[seat].deck.length ||
      s.players[seat].discard.some((c) => basicType(s, c) !== undefined),
  ),
  prerequisite("w3.letter", (s, seat) => lostOnLastOpponentTurn(s, seat)),
  prerequisite("std.require-rocket-knockout", (s, seat, source) => {
    const own = s.players[seat];
    const rival = s.players[other(seat)];
    const canRedraw =
      own.deck.length > 0 ||
      own.hand.some((card) => card !== source) ||
      rival.deck.length > 0 ||
      rival.hand.length > 0;
    return (
      canRedraw &&
      lostOnLastOpponentTurn(s, seat, { predicate: { kind: "namePrefix", value: "火箭队的" } })
    );
  }),
  prerequisite("std.require-rocket-pair", (s, seat) => {
    const { active, bench } = s.players[seat];
    return (
      !!active &&
      pokemon(s, active).name.startsWith("火箭队的") &&
      bench.some((host) => pokemon(s, host).name.startsWith("火箭队的"))
    );
  }),
  prerequisite(
    "std.require-poisoned-opponent",
    (s, seat) => !!s.players[other(seat)].active?.conditions.poison,
  ),
  prerequisite(
    "std.require-last-card",
    (s, seat, source) => s.players[seat].hand.length === 1 && s.players[seat].hand[0] === source,
  ),
  prerequisite(
    "std.require-two-other-cards",
    (s, seat, source) => s.players[seat].hand.filter((card) => card !== source).length >= 2,
  ),
  prerequisite(
    "std.require-second-opening-turn",
    (s, seat) => seat !== s.first && s.players[seat].personalTurns === 1,
  ),
  prerequisite(
    "std.require-supporter-and-damage",
    (s, seat) =>
      s.players[seat].supporterUsed &&
      board(s.players[seat]).some((host) => host.damageCounters > 0),
  ),
  prerequisite(
    "std.require-deck-or-rival-bench",
    (s, seat) => s.players[seat].deck.length > 0 || s.players[other(seat)].bench.length > 0,
  ),
  prerequisite(
    "std.require-deck-or-hidden-prize",
    (s, seat) =>
      s.players[seat].deck.length > 0 || s.players[seat].prizes.some((p) => !!p.card && !p.faceUp),
  ),
  { id: "std.opening-supporter", allowFirstTurnSupporter: ({ zone }) => zone === "hand" },
  prerequisite(
    "std.require-active-festival",
    (s, seat) => s.players[seat].deck.length > 0 && has(s, s.players[seat].active, "festival"),
  ),
  prerequisite("std.require-rival-hand", (s, seat) => s.players[other(seat)].hand.length > 0),
  prerequisite("std.require-own-damage", (s, seat) =>
    board(s.players[seat]).some((e) => e.damageCounters > 0),
  ),
  prerequisite("std.require-active-damage", (s, seat) => !!s.players[seat].active?.damageCounters),
  prerequisite("std.require-damaged-dragon-active", (s, seat) => {
    const e = s.players[seat].active;
    return !!e?.damageCounters && pokemon(s, e).attribute === Energy.Dragon;
  }),
  prerequisite("std.require-either-redraw", (s, seat, source) => {
    const p = s.players[seat];
    const q = s.players[other(seat)];
    return !!(p.deck.length || q.deck.length || q.hand.length || p.hand.some((c) => c !== source));
  }),
  prerequisite("std.magnetic-absorption", (s, seat, source) => {
    const h = board(s.players[seat]).find((e) => isSourceHost(e, source));
    return (
      !!h &&
      remainingPrizes(s.players[other(seat)]) <= 4 &&
      s.players[seat].discard.some(
        (c) =>
          basicType(s, c) === Energy.Fighting && canAttachEnergy(s, h, definition(s, c), "discard"),
      )
    );
  }),
];
