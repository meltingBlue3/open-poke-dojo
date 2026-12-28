import {
  board,
  definition,
  other,
  pokemon,
  type CardScript,
  type EffectNode,
  type ScriptState,
  type SeatId,
  remainingPrizes,
  lostOnLastOpponentTurn,
} from "@open-poke-dojo/engine";

const bonus: CardScript = {
  id: "rules.coin-bonus",
  manualEffect({ s, seat, host }) {
    const p = s.players[seat];
    if (p.deck.length) return [{ kind: "draw_cards", count: host === p.active ? 2 : 1 }];
  },
};

function drawn(
  id: string,
  when: NonNullable<CardScript["canExecuteEffect"]>,
  count: (s: ScriptState, seat: SeatId) => number,
): CardScript {
  return {
    id,
    canExecuteEffect: when,
    effectExecute: ({ s, seat, ops, result }) =>
      ops.flow.complete(result(ops.zones.draw(seat, count(s, seat)))),
  };
}

type Context = Parameters<NonNullable<CardScript["effectExecute"]>>[0];

type Count = (s: Context["s"], seat: Context["seat"]) => number;

function handRefill(id: string, target: Count, payment: number): CardScript {
  return {
    id,
    canExecuteEffect: (s, seat, source) => {
      const p = s.players[seat];
      const after = p.hand.filter((card) => card !== source).length - payment;
      return p.deck.length > 0 && after < target(s, seat);
    },
    effectExecute({ s, seat, ops, result }) {
      const n = Math.max(0, target(s, seat) - s.players[seat].hand.length);
      ops.flow.complete(result(ops.zones.draw(seat, n)));
    },
  };
}

const surfer: CardScript = {
  id: "w3.surfer",
  canExecuteEffect: (s, seat, source) => {
    const p = s.players[seat];
    return (
      p.bench.length > 0 || (p.deck.length > 0 && p.hand.filter((c) => c !== source).length < 5)
    );
  },
  effectExecute({ s, seat, ops }) {
    const nodes: EffectNode[] = [];
    if (s.players[seat].bench.length)
      nodes.push({ kind: "switch_active", side: "self", target: "active" });
    nodes.push({ kind: "draw_cards", count: { untilHand: 5 } });
    ops.flow.pushSubFrame(nodes);
  },
};

const lacey: CardScript = {
  id: "rules.lacey-prize-draw",
  effectExecute({ s, seat, ops, result }) {
    ops.flow.complete(
      result(ops.zones.draw(seat, remainingPrizes(s.players[other(seat)]) <= 3 ? 8 : 4)),
    );
  },
};

export const handDrawScripts: readonly CardScript[] = [
  bonus,
  lacey,
  handRefill(
    "std.rocket-arianna",
    (s, seat) =>
      board(s.players[seat]).every((host) => pokemon(s, host).name.startsWith("火箭队的")) ? 8 : 5,
    0,
  ),
  drawn(
    "std.own-stadium-bonus",
    () => true,
    (s, seat) => (s.stadium?.owner === seat ? 2 : 0),
  ),
  drawn(
    "std.rival-supporter-draw",
    () => true,
    (s, seat) =>
      2 *
      s.players[other(seat)].hand.filter((id) => {
        const card = definition(s, id);
        return card.category === "trainer" && card.subtype === "supporter";
      }).length,
  ),
  {
    id: "std.brassius",
    effectExecute({ s, seat, ops, result }) {
      // The source is already staged. Even an empty hand shuffles a nonempty deck.
      const cards = [...s.players[seat].hand];
      ops.zones.move({ seat, from: "hand", cards, to: "deck", position: "shuffle" });
      ops.flow.complete(result(ops.zones.draw(seat, cards.length + 1)));
    },
  },
  {
    id: "std.redraw-bottomed-hand",
    effectExecute({ seat, frame, ops, result }) {
      const returned = frame.locals[frame.stepIndex - 1]!.actualCount;
      ops.flow.complete(result(ops.zones.draw(other(seat), returned)));
    },
  },
  drawn(
    "w2.mc-bonus",
    () => true,
    (s, seat) => (remainingPrizes(s.players[other(seat)]) <= 3 ? 2 : 0),
  ),
  drawn(
    "w2.bench-draw",
    (s, seat) => s.players[other(seat)].bench.length > 0,
    (s, seat) => s.players[other(seat)].bench.length,
  ),
  surfer,
  handRefill("w3.iris", () => 6, 1),
  handRefill(
    "w3.grusha",
    (s, seat) =>
      board(s.players[seat]).some((h) =>
        h.attachments.some((a) => a.role === "basic_energy" || a.role === "special_energy"),
      )
        ? 5
        : 7,
    0,
  ),
  {
    id: "w3.parasol",
    effectExecute: ({ s, seat, ops, result }) =>
      ops.flow.complete(
        result(
          ops.zones.draw(seat, s.first !== seat && s.players[seat].personalTurns === 1 ? 8 : 4),
        ),
      ),
  },
  {
    id: "std.draw-two-if-ten",
    effectExecute({ s, seat, ops, result }) {
      const n = s.players[seat].hand.length >= 10 ? ops.zones.draw(seat, 2) : 0;
      ops.flow.complete(result(n));
    },
  },
  {
    id: "rules.unfair-stamp",
    canExecuteEffect: (s, seat) => lostOnLastOpponentTurn(s, seat),
    effectExecute({ s, seat, ops, result }) {
      const rival = other(seat);
      for (const player of [seat, rival]) {
        ops.zones.move({
          seat: player,
          from: "hand",
          to: "deck",
          cards: [...s.players[player].hand],
          position: "bottom",
          reveal: "none",
        });
        ops.flow.shuffle(player, "deck");
      }
      const n = ops.zones.draw(seat, 5) + ops.zones.draw(rival, 2);
      ops.flow.complete(result(n));
    },
  },
];
