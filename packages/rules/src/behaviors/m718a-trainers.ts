import { parameters, multipleOfTen } from "./parameters.js";
import {
  board,
  Energy,
  other,
  pokemon,
  remainingPrizes,
  type CardScript,
  type EffectNode,
} from "@open-poke-dojo/engine";
import { makeDiscardRecoveryScript } from "./combinators.js";
import { m718aItems } from "./m718a-trainers-items.js";
import { m718aField } from "./m718a-trainers-field.js";

const gate = (
  id: string,
  canExecuteEffect: NonNullable<CardScript["canExecuteEffect"]>,
): CardScript => ({
  id,
  canExecuteEffect,
  effectExecute({ ops, result }) {
    ops.flow.complete(result(0));
  },
});
const ownDamage = gate("std.require-own-damage", (s, seat) =>
  board(s.players[seat]).some((e) => e.damageCounters > 0),
);
const activeDamage = gate(
  "std.require-active-damage",
  (s, seat) => !!s.players[seat].active?.damageCounters,
);
const dragonDamage = gate("std.require-damaged-dragon-active", (s, seat) => {
  const e = s.players[seat].active;
  return !!e?.damageCounters && pokemon(s, e).attribute === Energy.Dragon;
});
const redraw = gate("std.require-either-redraw", (s, seat, source) => {
  const p = s.players[seat],
    q = s.players[other(seat)];
  return !!(p.deck.length || q.deck.length || q.hand.length || p.hand.some((c) => c !== source));
});
const trim: CardScript = {
  id: "std.trim-both-hands-to-five",
  canExecuteEffect: (s, seat, source) =>
    s.players[other(seat)].hand.length > 5 ||
    s.players[seat].hand.filter((c) => c !== source).length > 5,
  effectExecute({ s, seat, ops, result }) {
    const nodes: EffectNode[] = [];
    for (const side of ["opponent", "self"] as const) {
      const count = s.players[side === "self" ? seat : other(seat)].hand.length - 5;
      if (count > 0) nodes.push({ kind: "move_hand", side, destination: "discard", count });
    }
    if (nodes.length) ops.flow.pushSubFrame(nodes);
    else ops.flow.complete(result(0));
  },
};
const vest: CardScript = {
  id: "std.defiance-vest",
  onQueryDamage({ s, seat, step, host, defender, user }) {
    if (
      step === "D5" &&
      host === defender &&
      board(s.players[other(seat)]).includes(user) &&
      remainingPrizes(s.players[seat]) > remainingPrizes(s.players[other(seat)])
    )
      return { delta: -40 };
  },
};
const practice: CardScript = {
  id: "std.stage-one-active-damage",
  onQueryDamage({ s, step, user, defender }) {
    if (
      step === "D2" &&
      pokemon(s, user).stage === "stage1" &&
      defender === s.players[other(s.current)].active
    )
      return { delta: 10 };
  },
};
const healActive: CardScript = {
  id: "std.heal-current-active",
  validateParams: parameters({ amount: multipleOfTen(10, 990) }),
  effectExecute({ s, seat, ops, result }, p) {
    const h = s.players[seat].active;
    ops.flow.complete(result(h ? ops.board.heal({ seat, id: h.id }, Number(p?.amount)) : 0));
  },
};
const levincia = makeDiscardRecoveryScript(
  "std.recover-basic-lightning",
  (d) => d.category === "energy" && d.basic && !!d.provides?.includes(Energy.Lightning),
  2,
  "hand",
);
export const m718aTrainerScripts: readonly CardScript[] = [
  ...m718aItems,
  ...m718aField,
  ownDamage,
  activeDamage,
  dragonDamage,
  redraw,
  trim,
  vest,
  practice,
  levincia,
  healActive,
];
