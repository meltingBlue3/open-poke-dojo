import { flowOps, zonesOps } from "../operations.js";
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
import { cardPrompt, owner, completeHandler } from "./shared.js";

type InspectNode = NodeOf<
  | "bench_opponent_hand_basics"
  | "inspect_discard_opponent_supporters"
  | "inspect_discard_opponent_hand"
>;
function promptInspectHand(
  { s, seat, generation, base }: EffectPromptContext,
  n: InspectNode,
): PlayerPrompt | null {
  const rival = other(seat),
    player = s.players[rival];
  const bench = n.kind === "bench_opponent_hand_basics";
  const room = queryEffectiveBenchLimit(s, rival) - player.bench.length;
  if (!player.hand.length || (bench && room <= 0)) return null;
  // Issue generation-scoped references only to the inspecting controller.
  const candidates = player.hand.map((card, i) => ({
    searchRef: ["inspect", seat, generation, i].join("-"),
    print: s.instances[card]!.printId,
  }));
  const options = candidates.flatMap((candidate, i) => {
    const card = definition(s, player.hand[i]!);
    const eligible = bench
      ? canBenchBasic(card)
      : n.kind === "inspect_discard_opponent_hand" && matchesCardPredicate(card, n.predicate);
    return eligible ? [candidate.searchRef] : [];
  });
  const max = Math.min(
    n.kind === "inspect_discard_opponent_hand" ? n.max : Math.max(0, room),
    options.length,
  );
  return cardPrompt(
    base,
    "hand",
    n.kind,
    options,
    { min: 0, max },
    { targetSeat: rival, allowZero: true, uniqueEntities: true, candidates },
  );
}
function executeInspectHand(
  { tx, s, seat, prompt, answer, result }: EffectExecContext,
  n: InspectNode,
) {
  if (!prompt) {
    flowOps.complete(tx, result(0));
    return;
  }
  if (answer?.kind !== "select_cards") throw Error("inspection confirmation required");
  const rival = other(seat);
  const hand = s.players[rival].hand;
  const cards = answer.cards.map(
    (ref) => hand[prompt.candidates!.findIndex((c) => c.searchRef === ref)]!,
  );
  if (n.kind === "inspect_discard_opponent_hand") {
    zonesOps.inspectRivalHand(tx, seat);
    zonesOps.discard(tx, cards, false, false, rival);
    flowOps.complete(tx, result(cards.length, { selectedCards: cards }));
  } else {
    flowOps.complete(
      tx,
      result(zonesOps.resolveInspectedHand(tx, cards, n.kind === "bench_opponent_hand_basics"), {
        selectedCards: cards,
      }),
    );
  }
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
  return cardPrompt(base, "hand", n.kind, handRefs(s, actor), range, {
    ...(range.min === 0 ? { allowZero: true } : {}),
    uniqueEntities: true,
  });
}
function executeSwapHandDeckTop(
  { tx, s, prompt, answer: d, result }: EffectExecContext,
  n: NodeOf<"swap_hand_deck_top" | "discard_hand_cards">,
) {
  if (!prompt) {
    flowOps.complete(tx, result(0));
    return;
  }
  if (d?.kind !== "select_cards") throw Error("hand selection required");
  const actor = prompt.seat;
  const hand = s.players[actor].hand;
  const refs = handRefs(s, actor);
  const cards = d.cards.map((ref) => hand[refs.indexOf(ref)]!);
  if (n.kind === "swap_hand_deck_top") zonesOps.swapHandDeckTop(tx, cards[0]!);
  else zonesOps.discard(tx, cards, false, false, actor);
  flowOps.complete(tx, result(cards.length, { selectedCards: cards }));
}
function executeReturnHand(
  { tx, s, seat, result }: EffectExecContext,
  n: NodeOf<"return_hand" | "draw_cards">,
) {
  const sides = n.side === "both" ? [seat, other(seat)] : [owner(seat, n.side ?? "self")];
  let count = 0;
  for (const target of sides) {
    const player = s.players[target];
    if (n.kind === "return_hand") {
      count += zonesOps.returnHand(tx, target, n.destination);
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
    zonesOps.draw(tx, target, "effect", actual);
    count += actual;
  }
  flowOps.complete(tx, result(count));
}

export const zonesHandHandlers = Object.freeze([
  completeHandler("discard_top", ({ tx, seat }, n) =>
    zonesOps.discardTop(tx, owner(seat, n.side), n.count),
  ),
  defineHandler("bench_opponent_hand_basics", {
    prompt: promptInspectHand,
    execute: executeInspectHand,
  }),
  defineHandler("inspect_discard_opponent_supporters", {
    prompt: promptInspectHand,
    execute: executeInspectHand,
  }),
  defineHandler("inspect_discard_opponent_hand", {
    prompt: promptInspectHand,
    execute: executeInspectHand,
  }),
  defineHandler("return_hand_card", {
    prompt({ s, seat, base }, n) {
      const p = s.players[seat];
      const options = handRefs(s, seat).filter((_, i) =>
        matchesFilter(definition(s, p.hand[i]!), n.filter),
      );
      return options.length >= n.count
        ? cardPrompt(base, "hand", "return_pokemon_cost", options, n.count)
        : null;
    },
    execute({ tx, s, seat, answer: d, result }) {
      const p = s.players[seat];
      const cards =
        d?.kind === "select_cards" ? d.cards.map((r) => p.hand[handRefs(s, seat).indexOf(r)]!) : [];
      zonesOps.returnCardsToDeck(tx, cards);
      flowOps.complete(tx, result(cards.length, { selectedCards: cards }));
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
    execute({ tx, s, seat, result }, n) {
      const p = s.players[seat];
      zonesOps.reveal(tx, p.deck.slice(0, n.count));
      zonesOps.shuffleDeck(tx);
      flowOps.complete(tx, result(1));
    },
  }),
  completeHandler("shuffle_deck", ({ tx }) => zonesOps.shuffleDeck(tx)),
  defineHandler("discard_hand", {
    execute({ tx, s, seat, result }) {
      const p = s.players[seat];
      const cards = p.hand.slice();
      zonesOps.discard(tx, cards);
      flowOps.complete(tx, result(cards.length));
    },
  }),
  defineHandler("return_hand", { execute: executeReturnHand }),
  defineHandler("draw_cards", { execute: executeReturnHand }),
] as const);
