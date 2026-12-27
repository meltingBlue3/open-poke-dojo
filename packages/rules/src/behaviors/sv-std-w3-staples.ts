import { board, definition, type CardScript, type EffectNode } from "@open-poke-dojo/engine";
import { makeDiscardRecoveryScript } from "./sv-combinators.js";

type Check = NonNullable<CardScript["canExecuteEffect"]>;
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
const letter: Check = (s, seat) =>
  !!s.previousTurn &&
  s.previousTurn.turn === s.turn - 1 &&
  s.previousTurn.seat !== seat &&
  s.previousTurn.knockouts.some((k) => k.victimSeat === seat);
const discardedPokemon = (s: Context["s"], seat: Context["seat"]) =>
  s.players[seat].discard.filter((c) => definition(s, c).category === "pokemon");
const mimosa: CardScript = {
  id: "w3.mimosa",
  canExecuteEffect: (s, seat) =>
    s.players[seat].deck.length > 0 || discardedPokemon(s, seat).length > 0,
  effectPrompt: ({ s, seat, prompt }) =>
    prompt.selectCards({
      seat,
      zone: "discard",
      reason: "recover_pokemon",
      min: 1,
      max: 5,
      filter: (c) => discardedPokemon(s, seat).includes(c),
    }),
  effectExecute({ seat, answer, ops, result }) {
    const cards = answer?.kind === "cards" ? answer.cards : [];
    if (cards.length) {
      ops.zones.move({
        seat,
        from: "discard",
        cards,
        to: "deck",
        position: "bottom",
        reveal: "public",
      });
      ops.flow.shuffle(seat);
    }
    ops.flow.complete(result(cards.length + ops.zones.draw(seat, 3)));
  },
};
export const waveThreeScripts: readonly CardScript[] = [
  store,
  surfer,
  makeDiscardRecoveryScript(
    "w3.nemona",
    (d) => d.name === "妮莫" && d.category === "trainer" && d.subtype === "supporter",
    2,
    "hand",
  ),
  makeDiscardRecoveryScript(
    "w3.recover-supporters",
    (d) => d.category === "trainer" && d.subtype === "supporter",
    2,
    "hand",
  ),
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
  mimosa,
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
    id: "w3.letter",
    canExecuteEffect: letter,
    effectExecute: ({ ops, result }) => ops.flow.complete(result(0)),
  },
];
