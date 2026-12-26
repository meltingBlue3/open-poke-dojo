import { flowOps, zonesOps } from "../operations.js";
import { queryEffectiveBenchLimit } from "../../modifiers/index.js";
import { isHandCost, other, type SeatId } from "../../domain/content.js";
import type { CardInstanceId } from "../../domain/identity.js";
import { definition, top } from "../../state/queries.js";
import { Unresolved } from "../../modifiers/rules.js";
import {
  defineHandler,
  type NodeOf,
  type EffectExecContext,
  type EffectPromptContext,
} from "./types.js";
import { selectedCards } from "./shared.js";
import { selectionPrompt, type SelectionNode } from "./selection-prompt.js";

function revive(
  { tx, s, child }: EffectExecContext,
  targetSeat: SeatId,
  n: NodeOf<"bench_from_discard">,
  cards: CardInstanceId[],
) {
  zonesOps.take(tx, cards, n, targetSeat);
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
  { tx, s, frame: f, seat }: EffectExecContext,
  n: NodeOf<"pay_discard_cost" | "pay_lost_zone_cost">,
  cards: CardInstanceId[],
) {
  const p = s.players[seat];
  zonesOps.discard(tx, cards, true, n.kind === "pay_lost_zone_cost");
  if (
    f.returnTarget === "M" &&
    !isHandCost(f.nodes[f.stepIndex + 1]) &&
    p.hand.includes(f.sourceCards[0]!) &&
    definition(s, f.sourceCards[0]!).category === "trainer"
  )
    flowOps.stageTrainer(tx);
}
function executeSelection(ctx: EffectExecContext, n: SelectionNode) {
  const { tx, s, seat, prompt, answer: d, result } = ctx;
  if (!prompt) {
    flowOps.complete(tx, result(0, { selectedCards: [] }));
    return;
  }
  const cards = selectedCards(s, seat, prompt, d);
  if (n.kind === "bench_from_discard" && revive(ctx, prompt.targetSeat ?? seat, n, cards)) return;
  if (n.kind === "look_top") zonesOps.takeFromTop(tx, cards, n);
  if (n.kind === "recover_discard") {
    zonesOps.reveal(tx, cards);
    zonesOps.recover(tx, cards, n.destination);
  }
  if (n.kind === "search_deck") {
    if (n.reveal || n.destination === "deck_top") zonesOps.reveal(tx, cards);
    zonesOps.take(tx, cards, n);
  }

  if (isHandCost(n)) payCost(ctx, n, cards);
  const discardedTop = n.kind === "look_top" && n.discardAndDraw && !cards.length;
  flowOps.complete(
    tx,
    result(discardedTop ? 1 : cards.length, {
      selectedCards: cards,
      ...(n.kind === "select_cards" ? { executed: false, visibleChange: false } : {}),
      ...(isHandCost(n) ? { paidCards: cards, executed: false } : {}),
    }),
  );
}

function reorderPrompt({ s, seat, generation, base }: EffectPromptContext, n: NodeOf<"look_top">) {
  const targetSeat = n.side === "opponent" ? other(seat) : seat;
  const p = s.players[targetSeat],
    cards = p.deck.slice(0, n.count);
  return cards.length
    ? {
        ...base,
        kind: "choose_order" as const,
        options: cards.map((_, i) => i),
        max: cards.length,
        reason: "reorder_top",
        zone: "deck" as const,
        targetSeat,
        candidates: cards.map((id, i) => ({
          searchRef: ["deck", seat, generation, p.deckEpoch, i].join("-"),
          print: s.instances[id]!.printId,
        })),
      }
    : null;
}
function executeLook(ctx: EffectExecContext, n: NodeOf<"look_top">) {
  if (!n.reorder) return executeSelection(ctx, n);
  const { tx, seat, prompt, answer, result } = ctx;
  if (!prompt) return flowOps.complete(tx, result(0));
  if (answer?.kind !== "choose_order") throw Error("order required");
  zonesOps.reorderDeckTop(tx, n.side === "opponent" ? other(seat) : seat, answer.order);
  flowOps.complete(tx, result(answer.order.length));
}

export const deckSearchHandlers = Object.freeze([
  defineHandler("capture_search", {
    execute({ tx, s, seat, result, child }) {
      const p = s.players[seat];
      if (p.bench.length < queryEffectiveBenchLimit(s, seat) && p.deck.length)
        child([{ kind: "search_deck", max: 1, filter: "bench_basic" }, { kind: "shuffle_deck" }]);
      else flowOps.complete(tx, result(0));
    },
  }),
  defineHandler("look_top", {
    prompt: (ctx, n) => (n.reorder ? reorderPrompt(ctx, n) : selectionPrompt(ctx, n)),
    execute: executeLook,
  }),
  defineHandler("search_deck", { prompt: selectionPrompt, execute: executeSelection }),
  defineHandler("bench_from_discard", { prompt: selectionPrompt, execute: executeSelection }),
  defineHandler("recover_discard", { prompt: selectionPrompt, execute: executeSelection }),
  defineHandler("select_cards", { prompt: selectionPrompt, execute: executeSelection }),
  defineHandler("pay_discard_cost", { prompt: selectionPrompt, execute: executeSelection }),
  defineHandler("pay_lost_zone_cost", { prompt: selectionPrompt, execute: executeSelection }),
] as const);
