import type { Mutation } from "./mutate.js";
import { checkpoint } from "../checkpoints/knockout.js";
import { endTurn } from "../lifecycle/turn.js";
import { other } from "../domain/content.js";
import { effectPrompt, owner } from "../choices/effect.js";
import { board, top, handRefs } from "../state/queries.js";
import type { Decision } from "../state/model.js";
import type { EffectNode, StepResult } from "../resolution/frame.js";
function result(actualCount: number, extra: Partial<StepResult> = {}): StepResult {
  return {
    actualCount,
    executed: actualCount > 0,
    visibleChange: actualCount > 0,
    blocked: false,
    ...extra,
  };
}
export function finishAttack(m: Mutation) {
  m.finishDamage();
  checkpoint(m);
}
export function resolve(m: Mutation, answer?: Decision) {
  const s = m.s;
  while (s.stack.length) {
    const f = s.stack.at(-1)!,
      seat = f.controller,
      p = s.players[seat],
      n = f.nodes[f.stepIndex];
    if (!n) {
      if (f.returnTarget === "M") m.dispose("discard");
      m.popFrame();
      switch (f.returnTarget) {
        case "parent": {
          const effects = f.locals.filter((x) => !x.paidCards);
          const selectedCards = effects.findLast((x) => x.selectedCards)?.selectedCards;
          const selectedTargets = effects.findLast((x) => x.selectedTargets)?.selectedTargets;
          m.complete(
            result(
              effects.reduce((sum, x) => sum + (x.executed ? x.actualCount : 0), 0),
              {
                ...(selectedCards ? { selectedCards } : {}),
                ...(selectedTargets ? { selectedTargets } : {}),
                blocked: effects.some((x) => x.blocked),
                executed: effects.some((x) => x.executed),
                visibleChange: effects.some((x) => x.visibleChange),
              },
            ),
          );
          continue;
        }
        case "A6":
          return finishAttack(m);
        case "checkpoint":
          return checkpoint(m);
        case "Z":
          return endTurn(m);
        case "M":
          m.effectCheckpoint();
          return checkpoint(m);
      }
    }
    const d = answer;
    answer = undefined;
    const prompt = effectPrompt(s, !d);
    if (prompt && !d) return m.prompt(prompt);
    function child(nodes: EffectNode[], target = f.iterationTarget) {
      m.pushFrame(nodes, f.sourceCards, "parent", target);
    }
    switch (n.kind) {
      case "sequence":
      case "batch":
        child(n.nodes, n.iterationTarget);
        break;
      case "conditional":
        child(
          { has_hand: p.hand, has_deck: p.deck, has_bench: p.bench }[n.condition].length
            ? n.then
            : (n.otherwise ?? []),
        );
        break;
      case "dependent":
        child(f.locals[n.step]?.executed ? n.nodes : []);
        break;
      case "repeat":
        child(Array.from({ length: n.count }, () => ({ kind: "sequence", nodes: n.nodes })));
        break;
      case "for_each":
        child(
          board(s.players[owner(seat, n.side)]).map((e) => ({
            kind: "sequence",
            nodes: n.nodes,
            iterationTarget: e.id,
          })),
        );
        break;
      case "random_branch":
        child(m.flip("effect-branch") ? n.heads : n.tails);
        break;
      case "optional":
      case "choose_one":
        if (d?.kind !== "choose_option") throw Error("option required");
        child(n.kind === "optional" ? (d.option ? n.nodes : []) : n.branches[d.option]!);
        break;
      case "choose_order":
        if (d?.kind !== "choose_order") throw Error("order required");
        child(d.order.map((i) => ({ kind: "sequence", nodes: n.branches[i]! })));
        break;
      case "select_cards":
      case "pay_discard_cost":
      case "search_deck": {
        if (!prompt && n.kind === "select_cards") {
          m.complete(result(0, { selectedCards: [] }));
          break;
        }
        if (d?.kind !== "select_cards") throw Error("selection required");
        const pool =
          n.kind === "search_deck"
            ? p.deck
            : n.kind === "pay_discard_cost"
              ? p.hand
              : n.zone === "bench"
                ? p.bench.map(top)
                : p[n.zone];
        const cards = d.cards.map(
          (r) =>
            pool[
              prompt!.zone === "hand"
                ? handRefs(s, seat).indexOf(r)
                : (prompt!.candidates?.findIndex((c) => c.searchRef === r) ??
                  prompt!.options.indexOf(r))
            ]!,
        );
        if (n.kind === "search_deck") {
          if (n.reveal) m.reveal(cards);
          m.take(cards);
        }
        if (n.kind === "pay_discard_cost") {
          m.discard(cards, true);
          if (f.returnTarget === "M" && f.nodes[f.stepIndex + 1]?.kind !== "pay_discard_cost")
            m.stageTrainer();
        }
        m.complete(
          result(cards.length, {
            selectedCards: cards,
            ...(n.kind === "select_cards" ? { executed: false, visibleChange: false } : {}),
            ...(n.kind === "pay_discard_cost" ? { paidCards: cards, executed: false } : {}),
          }),
        );
        break;
      }
      case "reveal_shuffle":
        m.reveal(p.deck.slice(0, n.count));
        m.shuffleDeck();
        m.complete(result(1));
        break;
      case "shuffle_deck":
        m.shuffleDeck();
        m.complete(result(1));
        break;
      case "discard_hand": {
        const cards = p.hand.slice();
        m.discard(cards);
        m.complete(result(cards.length));
        break;
      }
      case "draw_cards": {
        const count = Math.min(n.count, p.deck.length);
        m.draw(seat, "effect", count);
        m.complete(result(count));
        break;
      }
      case "select_target":
      case "switch_active": {
        if (d?.kind !== "select_target") {
          m.complete(result(0, { selectedTargets: [] }));
          break;
        }
        const a = owner(seat, n.side),
          player = s.players[a],
          i = Number(d.target.split("-").at(-1));
        const id = board(player)[n.kind === "switch_active" && n.target === "active" ? 0 : i]!.id;
        if (n.kind === "select_target") {
          m.complete(result(0, { selectedTargets: [id] }));
          break;
        }
        const ok = m.swap(a, i - 1, n.target, f.window === "A5" ? "attack" : "trainer");
        m.complete(result(Number(ok), { blocked: !ok, selectedTargets: [id] }));
        break;
      }
      case "allocate_damage_counters": {
        const a = other(seat),
          bench = s.players[a].bench;
        const allocations = d?.kind === "allocate_counters" ? d.allocations : [];
        const count = allocations.reduce((sum, x, i) => sum + m.placeCounters(a, bench[i]!, x), 0);
        m.complete(
          result(count, {
            blocked: !!bench.length && count < n.total,
            selectedTargets: bench.filter((_, i) => allocations[i]).map((e) => e.id),
          }),
        );
        break;
      }
      case "place_counter": {
        const target =
          f.iterationTarget ??
          s.stack.flatMap((frame) => frame.locals).findLast((x) => x.selectedTargets)
            ?.selectedTargets?.[0];
        const a = board(p).some((e) => e.id === target) ? seat : other(seat);
        const e = board(s.players[a]).find((x) => x.id === target);
        const count = e ? m.placeCounters(a, e, n.count) : 0;
        m.complete(result(count, { blocked: !!e && !count }));
        break;
      }
      case "dispose_in_use":
        m.complete(result(m.dispose(n.destination ?? "discard")));
        break;
    }
  }
}
