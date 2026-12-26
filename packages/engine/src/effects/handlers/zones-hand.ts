import { flowOps, zonesOps } from "../operations.js";
import { queryEffectiveBenchLimit } from "../../modifiers/index.js";
import { canBenchBasic, other } from "../../domain/content.js";
import { matchesCardPredicate } from "../../domain/predicate.js";
import type { PlayerPrompt } from "../../state/model.js";
import { definition, handRefs, boardTraitCount, remainingPrizes } from "../../state/queries.js";
import {
  defineHandler,
  type NodeOf,
  type EffectExecContext,
  type EffectPromptContext,
} from "./types.js";
import { cardPrompt, owner, completeHandler } from "./shared.js";

type InspectNode = NodeOf<"inspect_hand">;
function promptInspectHand(
  { s, seat, generation, base }: EffectPromptContext,
  n: InspectNode,
): PlayerPrompt | null {
  const rival = other(seat),
    player = s.players[rival];
  const bench = n.destination === "bench";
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
      : n.max !== "all" && matchesCardPredicate(card, n.predicate);
    return eligible ? [candidate.searchRef] : [];
  });
  const max = Math.min(bench ? Math.max(0, room) : n.max === "all" ? 0 : n.max, options.length);
  return cardPrompt(
    base,
    "hand",
    bench
      ? "bench_opponent_hand_basics"
      : n.max === "all"
        ? "inspect_discard_opponent_supporters"
        : "inspect_discard_opponent_hand",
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
  zonesOps.inspectRivalHand(tx, seat);
  if (n.destination === "bench") zonesOps.benchFromZone(tx, rival, "hand", cards);
  else if (n.max === "all") {
    const matched = hand.filter((id) => matchesCardPredicate(definition(s, id), n.predicate));
    zonesOps.discard(tx, matched, false, false, rival);
    return flowOps.complete(tx, result(matched.length, { selectedCards: matched }));
  } else zonesOps.discard(tx, cards, false, false, rival);
  flowOps.complete(tx, result(cards.length, { selectedCards: cards }));
}
function promptDiscardHandCards(
  { s, actor, base }: EffectPromptContext,
  n: NodeOf<"move_hand">,
): PlayerPrompt | null {
  const p = s.players[actor];
  if (!p.hand.length || n.count === "all") return null;
  const range =
    n.min !== undefined
      ? { min: n.min, max: Math.min(n.max, p.hand.length) }
      : (() => {
          const count = Math.min(n.count, p.hand.length);
          return { min: count, max: count, exact: count };
        })();
  if (range.min > range.max) return null;
  return cardPrompt(base, "hand", "discard_hand_cards", handRefs(s, actor), range, {
    ...(range.min === 0 ? { allowZero: true } : {}),
    uniqueEntities: true,
  });
}
function executeDiscardHandCards({ tx, s, prompt, answer: d, result }: EffectExecContext) {
  if (!prompt) {
    flowOps.complete(tx, result(0));
    return;
  }
  if (d?.kind !== "select_cards") throw Error("hand selection required");
  const actor = prompt.seat;
  const hand = s.players[actor].hand;
  const refs = handRefs(s, actor);
  const cards = d.cards.map((ref) => hand[refs.indexOf(ref)]!);
  zonesOps.discard(tx, cards, false, false, actor);
  flowOps.complete(tx, result(cards.length, { selectedCards: cards }));
}
function executeReturnHand(
  { tx, s, seat, result }: EffectExecContext,
  n: NodeOf<"move_hand" | "draw_cards">,
) {
  const sides = n.side === "both" ? [seat, other(seat)] : [owner(seat, n.side ?? "self")];
  let count = 0;
  for (const target of sides) {
    const player = s.players[target];
    if (n.kind === "move_hand") {
      if (n.destination === "discard") {
        const cards = player.hand.slice();
        zonesOps.discard(tx, cards, false, false, target);
        count += cards.length;
      } else count += zonesOps.returnHand(tx, target, n.destination);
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
  defineHandler("inspect_hand", { prompt: promptInspectHand, execute: executeInspectHand }),
  defineHandler("move_hand", {
    promptActor: (_s, frame, n) =>
      n.count === "all" ? frame.controller : owner(frame.controller, n.side ?? "self"),
    prompt: promptDiscardHandCards,
    execute: (ctx, n) =>
      n.count === "all" ? executeReturnHand(ctx, n) : executeDiscardHandCards(ctx),
  }),
  completeHandler("shuffle_deck", ({ tx, s, seat }, n) => {
    if (n.reveal) zonesOps.reveal(tx, s.players[seat].deck.slice(0, n.reveal));
    zonesOps.shuffleDeck(tx);
  }),
  defineHandler("draw_cards", { execute: executeReturnHand }),
] as const);
