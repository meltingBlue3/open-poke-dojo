import { queryEffectiveBenchLimit } from "../../modifiers/index.js";
import { isHandCost, type SeatId } from "../../domain/content.js";
import type { CardInstanceId } from "../../domain/identity.js";
import { definition, top } from "../../state/queries.js";
import { Unresolved } from "../../modifiers/rules.js";
import { defineHandler, type NodeOf, type EffectExecContext } from "./types.js";
import { selectedCards } from "./shared.js";
import { selectionPrompt } from "./selection-prompt.js";

type SelectionNode = NodeOf<
  | "select_cards"
  | "look_top"
  | "pay_discard_cost"
  | "pay_lost_zone_cost"
  | "search_deck"
  | "bench_from_discard"
  | "recover_discard"
>;
function revive(
  { m, s, child }: EffectExecContext,
  targetSeat: SeatId,
  n: NodeOf<"bench_from_discard">,
  cards: CardInstanceId[],
) {
  m.take(cards, n, targetSeat);
  if (n.onPlaced) {
    const follow = n.onPlaced[0];
    if (
      n.max > 2 ||
      !n.exact ||
      n.side === "opponent" ||
      n.onPlaced.length !== 1 ||
      follow?.kind !== "attach_effect_energy" ||
      follow.target !== "iteration" ||
      follow.zone !== "discard" ||
      follow.max > 2 ||
      follow.optional ||
      follow.min !== undefined
    )
      throw new Unresolved("unsupported simultaneous revival allocation");
    const revived = s.players[targetSeat].bench.filter((e) => cards.includes(top(e)));
    child(
      revived.map((e, i) => ({
        kind: "sequence",
        nodes: n.onPlaced!,
        iterationTarget: e.id,
        remainingIterationTargets: revived.slice(i + 1).map((x) => x.id),
      })),
    );
    return true;
  }
  return false;
}
function payCost(
  { m, s, frame: f, seat }: EffectExecContext,
  n: NodeOf<"pay_discard_cost" | "pay_lost_zone_cost">,
  cards: CardInstanceId[],
) {
  const p = s.players[seat];
  m.discard(cards, true, n.kind === "pay_lost_zone_cost");
  if (
    f.returnTarget === "M" &&
    !isHandCost(f.nodes[f.stepIndex + 1]) &&
    p.hand.includes(f.sourceCards[0]!) &&
    definition(s, f.sourceCards[0]!).category === "trainer"
  )
    m.stageTrainer();
}
function executeSelection(ctx: EffectExecContext, n: SelectionNode) {
  const { m, s, seat, prompt, answer: d, result } = ctx;
  if (!prompt) {
    m.complete(result(0, { selectedCards: [] }));
    return;
  }
  const cards = selectedCards(s, seat, prompt, d);
  if (n.kind === "bench_from_discard" && revive(ctx, prompt.targetSeat ?? seat, n, cards)) return;
  if (n.kind === "look_top") m.takeFromTop(cards, n);
  if (n.kind === "recover_discard") {
    m.reveal(cards);
    m.recover(cards, n.destination);
  }
  if (n.kind === "search_deck") {
    if (n.reveal || n.destination === "deck_top") m.reveal(cards);
    m.take(cards, n);
  }

  if (isHandCost(n)) payCost(ctx, n, cards);
  const discardedTop = n.kind === "look_top" && n.discardAndDraw && !cards.length;
  m.complete(
    result(discardedTop ? 1 : cards.length, {
      selectedCards: cards,
      ...(n.kind === "select_cards" ? { executed: false, visibleChange: false } : {}),
      ...(isHandCost(n) ? { paidCards: cards, executed: false } : {}),
    }),
  );
}

export const deckSearchHandlers = [
  defineHandler("capture_search", {
    execute({ m, s, seat, result, child }) {
      const p = s.players[seat];
      if (p.bench.length < queryEffectiveBenchLimit(s, seat) && p.deck.length)
        child([{ kind: "search_deck", max: 1, filter: "bench_basic" }, { kind: "shuffle_deck" }]);
      else m.complete(result(0));
    },
  }),
  defineHandler("look_top", { prompt: selectionPrompt, execute: executeSelection }),
  defineHandler("search_deck", { prompt: selectionPrompt, execute: executeSelection }),
  defineHandler("bench_from_discard", { prompt: selectionPrompt, execute: executeSelection }),
  defineHandler("recover_discard", { prompt: selectionPrompt, execute: executeSelection }),
  defineHandler("select_cards", { prompt: selectionPrompt, execute: executeSelection }),
  defineHandler("pay_discard_cost", { prompt: selectionPrompt, execute: executeSelection }),
  defineHandler("pay_lost_zone_cost", { prompt: selectionPrompt, execute: executeSelection }),
] as const;
