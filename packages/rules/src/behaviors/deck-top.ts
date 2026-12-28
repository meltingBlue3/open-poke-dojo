import { integer, parameters } from "./parameters.js";
import {
  other,
  type CardDefinition,
  type CardInstanceId,
  type CardScript,
  type RuleContext,
  type ScriptState,
  type SeatId,
  Energy,
} from "@open-poke-dojo/engine";
import { makeLookTopPickScript } from "./combinators.js";
import { pkm, colored } from "./card-filters.js";

const group = (min: number, max: number, filter: (d: CardDefinition) => boolean) => ({
  min,
  max,
  filter,
});

const topPicks = [
  makeLookTopPickScript({
    id: "std.hassel",
    count: 8,
    groups: [group(1, 3, () => true)],
    remainder: "deck_shuffle",
    reveal: false,
  }),
  makeLookTopPickScript({
    id: "w2.bug",
    count: 7,
    groups: [group(0, 2, colored(Energy.Grass))],
    remainder: "deck_shuffle",
    reveal: true,
  }),
  makeLookTopPickScript({
    id: "w2.look-pokemon-trainer",
    count: 7,
    groups: [group(0, 1, pkm), group(0, 1, (d) => d.category === "trainer")],
    remainder: "deck_shuffle",
    reveal: true,
  }),
  makeLookTopPickScript({
    id: "std.top-four-supporters",
    count: 4,
    groups: [group(0, 4, (d) => d.category === "trainer" && d.subtype === "supporter")],
    remainder: "deck_shuffle",
    reveal: true,
  }),
];

const topFive = (s: ScriptState, seat: SeatId) => s.players[seat].deck.slice(0, 5);

const list = (d: unknown, top: CardInstanceId[]) =>
  Array.isArray(d) ? top.filter((c) => d.includes(c)) : [];

function validOrder(raw: unknown, top: CardInstanceId[]) {
  return (
    Array.isArray(raw) && new Set(raw).size === raw.length && raw.every((c) => top.includes(c))
  );
}

function finishReorder(ctx: RuleContext, discarded: CardInstanceId[], ordered: CardInstanceId[]) {
  const { seat, ops, result } = ctx;
  if (discarded.length)
    ops.zones.move({ seat, from: "deck", to: "discard", cards: discarded, reveal: "public" });
  if (ordered.length)
    ops.zones.move({
      seat,
      from: "deck",
      to: "deck",
      position: "top",
      cards: ordered,
      reveal: "none",
    });
  ops.flow.complete(result(discarded.length + ordered.length));
}

const reorder: CardScript = {
  id: "w3.deck-reorder",
  canExecuteEffect: (s, seat) => s.players[seat].deck.length > 0,
  effectPrompt({ s, seat, frame, prompt }) {
    const d = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    const top = topFive(s, seat);
    const discarded = list(d?.discarded, top);
    const ordered = list(d?.ordered, top);
    const available = top.filter((c) => !discarded.includes(c) && !ordered.includes(c));
    return prompt.selectCards({
      seat,
      zone: "deck",
      min: d ? 1 : 0,
      max: d ? 1 : top.length,
      reason: d ? "choose_next_deck_top" : "discard_from_top",
      filter: (c) => available.includes(c),
    });
  },
  effectExecute(ctx) {
    const { s, seat, frame, ops, answer } = ctx;
    const d = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    const top = topFive(s, seat);
    const cards = answer?.kind === "cards" ? answer.cards : [];
    if (!d) {
      if (cards.length === top.length) return finishReorder(ctx, cards, []);
      return ops.flow.setStepState({ discarded: cards, ordered: [] });
    }
    const discarded = list(d.discarded, top);
    const ordered = [...(Array.isArray(d.ordered) ? d.ordered : []), ...cards];
    if (discarded.length + ordered.length < top.length)
      return ops.flow.setStepState({ discarded, ordered });
    const inOrder = ordered.map((c) => top.find((x) => x === c)!);
    finishReorder(ctx, discarded, inOrder);
  },
  effectValidateStepState(s, f, d) {
    const top = topFive(s, f.controller);
    const { discarded, ordered } = d;
    return (
      Object.keys(d).length === 2 &&
      validOrder(discarded, top) &&
      validOrder(ordered, top) &&
      Array.isArray(discarded) &&
      Array.isArray(ordered) &&
      !ordered.some((c) => discarded.includes(c)) &&
      discarded.length + ordered.length < top.length
    );
  },
};

// Choose in top-to-bottom order. Both identities stay in the original private deck until
// the last answer; no card movement (or observable intermediate hand) at either prompt.
const cipher: CardScript = {
  id: "rules.ciphermaniacs-codebreaking",
  effectPrompt({ seat, frame, prompt }) {
    const first = frame.stepState?.kind === "behavior" ? frame.stepState.data.first : undefined;
    return prompt.selectCards({
      seat,
      zone: "deck",
      reason: first ? "cipher_second" : "cipher_top",
      min: 1,
      max: 1,
      revealAllToActor: true,
      filter: (id) => id !== first,
    });
  },
  effectExecute({ s, seat, frame, answer, ops, result }) {
    const deck = s.players[seat].deck;
    const data = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    const first = deck.find((id) => id === data?.first);
    const pick = answer?.kind === "cards" ? answer.cards[0] : undefined;
    if (!pick) throw Error("a private deck selection is required");
    if (!first && deck.length > 1) return ops.flow.setStepState({ first: pick });
    const ordered = first ? [first, pick] : [pick];
    ops.zones.move({ seat, from: "deck", to: "hand", cards: ordered, reveal: "none" });
    ops.flow.shuffle(seat, "deck");
    // Return the hidden staging batch once (one hand-reference rotation), then reorder it atomically.
    ops.zones.move({
      seat,
      from: "hand",
      to: "deck",
      position: "bottom",
      cards: ordered,
      reveal: "none",
    });
    ops.zones.move({
      seat,
      from: "deck",
      to: "deck",
      position: "top",
      cards: ordered,
      reveal: "none",
    });
    ops.flow.complete(result(ordered.length));
  },
  effectValidateStepState(s, frame, data) {
    const deck = s.players[frame.controller].deck;
    return (
      Object.keys(data).length === 1 && deck.length > 1 && deck.some((id) => id === data.first)
    );
  },
};

const discardOpponentTop: CardScript = {
  id: "rules.discard-opponent-top",
  validateParams: parameters({ count: integer(1, 60) }),
  effectExecute({ s, seat, ops, result }, p) {
    const rival = other(seat);
    const cards = s.players[rival].deck.slice(0, Number(p?.count));
    ops.flow.complete(result(ops.zones.move({ seat: rival, from: "deck", to: "discard", cards })));
  },
};

export const deckTopScripts: readonly CardScript[] = [
  ...topPicks,
  {
    id: "std.inspect-top",
    validateParams: parameters({ count: integer(1, 60) }),
    effectPrompt({ s, seat, prompt }, params) {
      const top = s.players[seat].deck.slice(0, Number(params?.count));
      return prompt.selectCards({
        seat,
        zone: "deck",
        reason: "inspect_top",
        min: 0,
        max: 0,
        confirmEmpty: true,
        filter: (card) => top.includes(card),
      });
    },
    effectExecute({ s, seat, ops, result }, params) {
      const count = Math.min(s.players[seat].deck.length, Number(params?.count));
      ops.zones.inspect(seat, "deck", count);
      ops.flow.complete(result(count, { visibleChange: false }));
    },
  },
  {
    id: "std.shuffle-top-to-bottom",
    validateParams: parameters({ count: integer(1, 60) }),
    effectExecute({ s, seat, ops, result }, params) {
      const cards = s.players[seat].deck.slice(0, Number(params?.count));
      const count = ops.zones.move({
        seat,
        from: "deck",
        to: "deck",
        cards,
        position: "shuffle_bottom",
        reveal: "none",
      });
      ops.flow.complete(result(count));
    },
  },
  {
    id: "w4.rika",
    canExecuteEffect: (s, seat) => s.players[seat].deck.length > 0,
    effectPrompt({ s, seat, prompt }) {
      const top = s.players[seat].deck.slice(0, 4);
      return prompt.selectCards({
        seat,
        zone: "deck",
        max: 2,
        filter: (card) => top.includes(card),
        reason: "look_top",
      });
    },
    effectExecute({ s, seat, answer, ops, result }) {
      const cards = answer?.kind === "cards" ? answer.cards : [];
      const rest = s.players[seat].deck.slice(0, 4).filter((card) => !cards.includes(card));
      const count = ops.zones.move({ seat, from: "deck", to: "hand", cards, reveal: "none" });
      if (rest.length)
        ops.zones.move({
          seat,
          from: "deck",
          to: "deck",
          position: "shuffle_bottom",
          cards: rest,
          reveal: "none",
        });
      ops.flow.complete(result(count));
    },
  },
  reorder,
  cipher,
  discardOpponentTop,
];
