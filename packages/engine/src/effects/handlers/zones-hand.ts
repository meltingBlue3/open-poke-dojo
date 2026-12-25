import { queryEffectiveBenchLimit } from "../../modifiers/index.js";
import { canBenchBasic, other } from "../../domain/content.js";
import { matchesCardPredicate } from "../../domain/predicate.js";
import type { PlayerPrompt } from "../../state/model.js";
import { matchesFilter } from "../../choices/filters.js";
import { definition, handRefs, boardTraitCount, remainingPrizes } from "../../state/queries.js";
import {
  defineHandler,
  type NodeOf,
  type EffectExecContext,
  type EffectPromptContext,
} from "./types.js";
import { owner } from "./shared.js";

function promptBenchOpponentHandBasics(
  { s, seat, generation, base }: EffectPromptContext,
  n: NodeOf<"bench_opponent_hand_basics" | "inspect_discard_opponent_supporters">,
): PlayerPrompt | null {
  const rival = other(seat),
    player = s.players[rival];
  const room = queryEffectiveBenchLimit(s, rival) - player.bench.length;
  if (!player.hand.length || (n.kind === "bench_opponent_hand_basics" && room <= 0)) return null;
  // Issue one-generation references to the controller, never the opponent’s ordinary hand refs.
  const candidates = player.hand.map((card, i) => ({
    searchRef: ["inspect", seat, generation, i].join("-"),
    print: s.instances[card]!.printId,
  }));
  const options =
    n.kind === "bench_opponent_hand_basics"
      ? candidates.flatMap((c, i) =>
          canBenchBasic(definition(s, player.hand[i]!)) ? [c.searchRef] : [],
        )
      : [];
  return {
    ...base,
    kind: "select_cards",
    zone: "hand",
    targetSeat: rival,
    filterDesc: n.kind,
    min: 0,
    max: Math.min(Math.max(0, room), options.length),
    allowZero: true,
    uniqueEntities: true,
    candidates,
    options,
  };
}
function executeBenchOpponentHandBasics(
  { m, s, seat, prompt, answer: d, result }: EffectExecContext,
  n: NodeOf<"bench_opponent_hand_basics" | "inspect_discard_opponent_supporters">,
) {
  if (!prompt) {
    m.complete(result(0));
    return;
  }
  if (d?.kind !== "select_cards") throw Error("inspection confirmation required");
  const rival = s.players[other(seat)];
  const cards = d.cards.map(
    (ref) => rival.hand[prompt.candidates!.findIndex((c) => c.searchRef === ref)]!,
  );
  m.complete(
    result(m.resolveInspectedHand(cards, n.kind === "bench_opponent_hand_basics"), {
      selectedCards: cards,
    }),
  );
}
function promptInspectDiscardHand(
  { s, seat, generation, base }: EffectPromptContext,
  n: NodeOf<"inspect_discard_opponent_hand">,
): PlayerPrompt | null {
  const rival = other(seat);
  const hand = s.players[rival].hand;
  if (!hand.length) return null;
  const candidates = hand.map((card, i) => ({
    searchRef: ["inspect", seat, generation, i].join("-"),
    print: s.instances[card]!.printId,
  }));
  const options = candidates.flatMap((candidate, i) =>
    matchesCardPredicate(definition(s, hand[i]!), n.predicate) ? [candidate.searchRef] : [],
  );
  return {
    ...base,
    kind: "select_cards",
    zone: "hand",
    targetSeat: rival,
    filterDesc: n.kind,
    min: 0,
    max: Math.min(n.max, options.length),
    allowZero: true,
    uniqueEntities: true,
    candidates,
    options,
  };
}

function executeInspectDiscardHand({ m, s, seat, prompt, answer, result }: EffectExecContext) {
  if (!prompt) {
    m.complete(result(0));
    return;
  }
  if (answer?.kind !== "select_cards") throw Error("inspection confirmation required");
  const rival = other(seat);
  const hand = s.players[rival].hand;
  const cards = answer.cards.map(
    (ref) => hand[prompt.candidates!.findIndex((c) => c.searchRef === ref)]!,
  );
  m.inspectRivalHand(seat);
  m.discard(cards, false, false, rival);
  m.complete(result(cards.length, { selectedCards: cards }));
}

function promptDiscardHandCards(
  { s, actor, base }: EffectPromptContext,
  n: NodeOf<"discard_hand_cards" | "swap_hand_deck_top">,
): PlayerPrompt | null {
  const p = s.players[actor];
  if (!p.hand.length || (n.kind === "swap_hand_deck_top" && !p.deck.length)) return null;
  const range =
    n.kind === "discard_hand_cards" && n.min !== undefined
      ? { min: n.min, max: Math.min(n.max, p.hand.length) }
      : (() => {
          const count = n.kind === "discard_hand_cards" ? Math.min(n.count, p.hand.length) : 1;
          return { min: count, max: count, exact: count };
        })();
  if (range.min > range.max) return null;
  return {
    ...base,
    kind: "select_cards",
    zone: "hand",
    filterDesc: n.kind,
    ...range,
    ...(range.min === 0 ? { allowZero: true } : {}),
    options: handRefs(s, actor),
    uniqueEntities: true,
  };
}
function executeSwapHandDeckTop(
  { m, s, prompt, answer: d, result }: EffectExecContext,
  n: NodeOf<"swap_hand_deck_top" | "discard_hand_cards">,
) {
  if (!prompt) {
    m.complete(result(0));
    return;
  }
  if (d?.kind !== "select_cards") throw Error("hand selection required");
  const actor = prompt.seat;
  const hand = s.players[actor].hand;
  const refs = handRefs(s, actor);
  const cards = d.cards.map((ref) => hand[refs.indexOf(ref)]!);
  if (n.kind === "swap_hand_deck_top") m.swapHandDeckTop(cards[0]!);
  else m.discard(cards, false, false, actor);
  m.complete(result(cards.length, { selectedCards: cards }));
}
function executeReturnHand(
  { m, s, seat, result }: EffectExecContext,
  n: NodeOf<"return_hand" | "draw_cards">,
) {
  const sides = n.side === "both" ? [seat, other(seat)] : [owner(seat, n.side ?? "self")];
  let count = 0;
  for (const target of sides) {
    const player = s.players[target];
    if (n.kind === "return_hand") {
      count += m.returnHand(target, n.destination);
      continue;
    }
    const prizes = remainingPrizes(player);
    const amount =
      typeof n.count === "number"
        ? n.count
        : n.count === "remaining_prizes"
          ? prizes
          : "untilHand" in n.count
            ? Math.max(0, n.count.untilHand - player.hand.length)
            : "untilOwnTrait" in n.count
              ? Math.max(0, boardTraitCount(s, target, n.count.untilOwnTrait) - player.hand.length)
              : prizes === n.count.whenRemaining
                ? n.count.then
                : n.count.otherwise;
    const actual = Math.min(amount, player.deck.length);
    m.draw(target, "effect", actual);
    count += actual;
  }
  m.complete(result(count));
}

export const zonesHandHandlers = [
  defineHandler("discard_top", {
    execute({ m, seat, result }, n) {
      m.complete(result(m.discardTop(owner(seat, n.side), n.count)));
    },
  }),
  defineHandler("bench_opponent_hand_basics", {
    prompt: promptBenchOpponentHandBasics,
    execute: executeBenchOpponentHandBasics,
  }),
  defineHandler("inspect_discard_opponent_supporters", {
    prompt: promptBenchOpponentHandBasics,
    execute: executeBenchOpponentHandBasics,
  }),
  defineHandler("inspect_discard_opponent_hand", {
    prompt: promptInspectDiscardHand,
    execute: executeInspectDiscardHand,
  }),
  defineHandler("return_hand_card", {
    prompt({ s, seat, base }, n) {
      const p = s.players[seat];
      const options = handRefs(s, seat).filter((_, i) =>
        matchesFilter(definition(s, p.hand[i]!), n.filter),
      );
      return options.length >= n.count
        ? {
            ...base,
            kind: "select_cards",
            zone: "hand",
            filterDesc: "return_pokemon_cost",
            options,
            min: n.count,
            max: n.count,
            exact: n.count,
          }
        : null;
    },
    execute({ m, s, seat, answer: d, result }) {
      const p = s.players[seat];
      const cards =
        d?.kind === "select_cards" ? d.cards.map((r) => p.hand[handRefs(s, seat).indexOf(r)]!) : [];
      m.returnCardsToDeck(cards);
      m.complete(result(cards.length, { selectedCards: cards }));
    },
  }),
  defineHandler("discard_hand_cards", {
    promptActor: (_s, frame, n) => owner(frame.controller, n.side ?? "self"),
    prompt: promptDiscardHandCards,
    execute: executeSwapHandDeckTop,
  }),
  defineHandler("swap_hand_deck_top", {
    prompt: promptDiscardHandCards,
    execute: executeSwapHandDeckTop,
  }),
  defineHandler("reveal_shuffle", {
    execute({ m, s, seat, result }, n) {
      const p = s.players[seat];
      m.reveal(p.deck.slice(0, n.count));
      m.shuffleDeck();
      m.complete(result(1));
    },
  }),
  defineHandler("shuffle_deck", {
    execute({ m, result }) {
      m.shuffleDeck();
      m.complete(result(1));
    },
  }),
  defineHandler("discard_hand", {
    execute({ m, s, seat, result }) {
      const p = s.players[seat];
      const cards = p.hand.slice();
      m.discard(cards);
      m.complete(result(cards.length));
    },
  }),
  defineHandler("return_hand", { execute: executeReturnHand }),
  defineHandler("draw_cards", { execute: executeReturnHand }),
] as const;
