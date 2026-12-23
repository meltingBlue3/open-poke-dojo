import type { Mutation } from "./mutate.js";
import { checkpoint } from "../checkpoints/knockout.js";
import { endTurn } from "../lifecycle/turn.js";
import { isHandCost, other } from "../domain/content.js";
import {
  movableBasicEnergy,
  effectEnergyHosts,
  fieldCards,
  opponentEnergyIndices,
} from "../choices/filters.js";
import { hit } from "../lifecycle/attack.js";
import { attacks, queryEffectiveBenchLimit } from "../modifiers/index.js";
import { effectPrompt, owner } from "../choices/effect.js";
import { field, has, Unresolved, energyIndices, executingAttack } from "../modifiers/rules.js";
import {
  board,
  boardTraitCount,
  top,
  handRefs,
  definition,
  energyUnits,
  remainingPrizes,
} from "../state/queries.js";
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
export function branch(m: Mutation) {
  const f = m.s.stack.at(-1)!,
    n = f.nodes[f.stepIndex];
  if (n?.kind !== "random_branch") throw Error("missing random branch");
  const heads = m.s.progress.coins.at(-1)!.rounds.at(-1)!.flips[0]!.adopted;
  m.pushFrame(heads ? n.heads : n.tails, f.sourceCards, "parent", f.iterationTarget);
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
          if (s.progress.borrowed?.parent === s.stack.at(-1)?.frameId) m.releaseBorrow();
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
        case "A4": {
          const declaration = s.events.findLast((event) => event.type === "attack");
          if (!declaration) throw Error("missing pre-damage declaration");
          const resource = executingAttack(s, declaration.attack)?.body;
          if (resource?.prizeOrEnergyDamage) {
            const selected = f.locals[0];
            return hit(
              m,
              declaration.attack,
              resource.damage + (selected?.actualCount ?? 0) * resource.prizeOrEnergyDamage.per,
              [],
              resource.prizeOrEnergyDamage.kind === "lost_board_energy"
                ? selected?.selectedCards
                : undefined,
            );
          }
          return hit(m, declaration.attack);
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
    if (!answer && m.interrupt({ kind: "effect" })) return;
    const d = answer;
    answer = undefined;
    const prompt = effectPrompt(s, !d);
    if (prompt && !d) return m.prompt(prompt);
    function child(
      nodes: EffectNode[],
      target = f.iterationTarget,
      remaining = f.remainingIterationTargets,
    ) {
      m.pushFrame(nodes, f.sourceCards, "parent", target, remaining);
    }
    switch (n.kind) {
      case "discard_all_self_energy": {
        const host = p.active!;
        const cards = host.attachments
          .filter((a) => a.role === "special_energy" || a.role === "basic_energy")
          .map((a) => a.card);
        m.removeBoardEnergy(cards, false);
        m.complete(result(cards.length));
        break;
      }
      case "heal_bench": {
        if (d?.kind === "select_cards")
          m.healBench(d.cards.map((ref) => Number(ref.split("-").at(-1))));
        m.complete(result(d?.kind === "select_cards" ? d.cards.length : 0));
        break;
      }
      case "discard_prize_attach_energy": {
        if (d?.kind === "choose_option") {
          const hasTarget = m.markBurstPrize(d.option);
          if (hasTarget) break;
        } else if (d?.kind === "select_target")
          m.finishBurstPrize(Number(d.target.split("-").at(-1)));
        m.complete(result(1));
        break;
      }
      case "select_attack_resource": {
        if (n.mode === "reveal_prize") {
          const id = d?.kind === "choose_option" ? m.flipPrize(d.option) : null;
          const card = id && definition(s, id);
          m.complete(
            result(
              card && card.category === "energy" && card.provides?.includes(n.attribute) ? 1 : 0,
            ),
          );
        } else {
          const cards =
            d?.kind === "select_cards"
              ? d.cards.map((ref) => {
                  if (n.mode === "discard_hand_energy")
                    return p.hand[handRefs(s, seat).indexOf(ref)]!;
                  const [host, index] = ref.split("-").slice(-2).map(Number);
                  return board(p)[host!]!.attachments[index!]!.card;
                })
              : [];
          if (n.mode === "discard_hand_energy") m.discard(cards);
          m.complete(result(cards.length, { selectedCards: cards }));
        }
        break;
      }
      case "move_basic_energy":
        if (d?.kind === "select_cards") {
          const card = movableBasicEnergy(s, seat, n.attribute)[
            prompt!.options.indexOf(d.cards[0]!)
          ]!.card;
          m.selectMovingEnergy(card);
        } else if (d?.kind === "select_target") {
          m.complete(result(1, m.moveBasicEnergy(Number(d.target.split("-").at(-1)), n.attribute)));
        } else m.complete(result(0));
        break;
      case "additional_discard":
        m.expandStep(
          d?.kind === "choose_option" && d.option === 1
            ? [{ kind: "pay_discard_cost", count: n.count }, ...n.paid]
            : n.unpaid,
        );
        break;
      case "return_hand_card": {
        const cards =
          d?.kind === "select_cards"
            ? d.cards.map((r) => p.hand[handRefs(s, seat).indexOf(r)]!)
            : [];
        m.returnCardsToDeck(cards);
        m.complete(result(cards.length, { selectedCards: cards }));
        break;
      }
      case "evolve_from_deck": {
        if (d?.kind === "select_target") {
          m.planEvolution(Number(d.target.split("-").at(-1)));
          break;
        }
        if (d?.kind !== "select_cards") {
          m.complete(result(0));
          break;
        }
        const cards = d.cards.map(
          (r) => p.deck[prompt!.candidates!.findIndex((c) => c.searchRef === r)]!,
        );
        const evolved = m.selectEvolution(cards);
        m.complete(result(evolved?.selectedCards.length ?? 0, evolved));
        break;
      }
      case "attach_hand_energy":
        m.complete(result(m.finishHandEnergy()));
        break;
      case "capture_search":
        if (p.bench.length < queryEffectiveBenchLimit(s, seat) && p.deck.length)
          child([{ kind: "search_deck", max: 1, filter: "bench_basic" }, { kind: "shuffle_deck" }]);
        else m.complete(result(0));
        break;
      case "discard_bench_to": {
        if (!prompt) {
          m.complete(result(0));
          break;
        }
        if (d?.kind !== "select_cards") throw Error("bench selection required");
        const target = owner(seat, n.side);
        const hosts = d.cards.map((ref) => s.players[target].bench[prompt.options.indexOf(ref)]!);
        for (const host of hosts) m.remove(target, host);
        m.complete(result(hosts.length, { selectedTargets: hosts.map((h) => h.id) }));
        break;
      }
      case "lock_attack": {
        if (d?.kind !== "choose_option") {
          m.complete(result(0));
          break;
        }
        const active = s.players[other(seat)].active!;
        const move = attacks(s, active)[d.option]!;
        const before = s.modifiers.length;
        m.modify({
          kind: "modifier",
          side: "opponent",
          modifier: {
            kind: "cannot_attack",
            scope: "entity",
            duration: "until_end_of_opponent_next_turn",
            filter: { attackSlotId: move.id },
            value: 1,
          },
        });
        m.complete(
          result(s.modifiers.length - before, {
            blocked: s.modifiers.length === before,
            selectedTargets: [active.id],
          }),
        );
        break;
      }
      case "discard_opponent_energy": {
        const host = s.players[other(seat)].active!;
        const qualifying = opponentEnergyIndices(s, seat, n);
        const indices = (
          n.count === "all"
            ? qualifying
            : d?.kind === "select_cards"
              ? d.cards.map((ref) => Number(ref.split("-").at(-1)))
              : []
        ).sort((a, b) => b - a);
        for (const index of indices) m.detach(host, index);
        m.complete(result(indices.length));
        break;
      }
      case "discard_top":
        m.complete(result(m.discardTop(owner(seat, n.side), n.count)));
        break;
      case "attach_effect_energy": {
        if (!prompt) {
          m.complete(result(0));
        } else if (d?.kind === "select_cards") {
          const cards = d.cards.map(
            (ref) => p[n.zone][prompt.candidates!.findIndex((c) => c.searchRef === ref)]!,
          );
          const host = effectEnergyHosts(s, seat, n, f.sourceCards[0], f.iterationTarget)[0];
          if (!cards.length) m.complete(result(0));
          else if (n.target === "source" || n.target === "iteration") {
            for (const card of cards) m.attachEffectEnergy(card, host!, n.zone);
            m.complete(result(cards.length, { selectedCards: cards }));
          } else m.prepareEnergy(cards);
        } else if (d?.kind === "select_target") {
          const attached = m.attachNextEffectEnergy(
            Number(d.target.split("-").at(-1)),
            n.zone,
            n.sameHost,
          );
          if (attached) m.complete(result(attached.length, { selectedCards: attached }));
        } else throw Error("energy selection required");
        break;
      }
      case "discard_energy_units": {
        if (!prompt) {
          m.complete(result(0));
          break;
        }
        if (d?.kind !== "select_cards") throw Error("energy discard required");
        const indices = d.cards.map((ref) => Number(ref.split("-").at(-1))).sort((a, b) => b - a);
        const cards = indices.map((i) => p.active!.attachments[i]!.card);
        for (const i of indices) m.detach(p.active!, i);
        m.complete(result(cards.length, { selectedCards: cards }));
        break;
      }
      case "exchange_prize": {
        if (!prompt) {
          m.complete(result(0));
          break;
        }
        if (d?.kind !== "select_cards") throw Error("prize selection required");
        const index = prompt.candidates!.findIndex((c) => c.searchRef === d.cards[0]);
        m.exchangePrize(index);
        m.complete(result(d.cards.length));
        break;
      }
      case "remove_field_card": {
        const available = fieldCards(s, n);
        // Freeze simultaneous targets before removing any attachment.
        const targets =
          d?.kind === "select_cards"
            ? d.cards.map((ref) => available[prompt!.options.indexOf(ref)]!)
            : available.slice(0, 1);
        let removed = 0;
        for (const target of targets) {
          const stadium = target.host === undefined ? definition(s, target.card) : undefined;
          const rootSource = s.stack[0]?.sourceCards[0];
          const root = rootSource ? definition(s, rootSource) : undefined;
          // Heat Factory ◇ can be selected (including as the only target).
          // Only an Item or Supporter actually played from hand is ineffective.
          if (
            stadium &&
            "immuneToHandTrainerEffects" in stadium &&
            stadium.immuneToHandTrainerEffects &&
            root?.category === "trainer" &&
            (root.subtype === "item" || root.subtype === "supporter") &&
            s.staging.some(
              (entry) => entry.card === rootSource && entry.purpose === "in_use_trainer",
            )
          )
            continue;
          m.removeFieldCard(target, n.destination);
          removed++;
        }
        m.complete(result(removed, { blocked: removed < targets.length }));
        break;
      }
      case "shuffle_source":
      case "discard_source": {
        const source = board(p).find((e) => top(e) === f.sourceCards[0]);
        if (source) m.remove(seat, source, n.kind === "shuffle_source" ? "deck" : "discard");
        m.complete(result(Number(!!source)));
        break;
      }
      case "bench_opponent_hand_basics":
      case "inspect_discard_opponent_supporters": {
        if (!prompt) {
          m.complete(result(0));
          break;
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
        break;
      }
      case "shuffle_opponent_hand_cards": {
        if (!prompt) m.complete(result(0));
        else if (d?.kind === "choose_option" && !f.inspectedCards)
          m.selectBlindHandCard(d.option, n.count);
        else if (d?.kind === "select_cards") m.complete(result(m.shuffleInspectedCards()));
        else throw Error("blind hand selection required");
        break;
      }
      case "shuffle_opponent_hand_card": {
        if (!prompt) m.complete(result(0));
        else if (d?.kind === "choose_option") m.inspectOpponent(d.option);
        else {
          m.shuffleInspected();
          m.complete(result(1));
        }
        break;
      }
      case "attach_deck_energy": {
        if (d?.kind === "select_cards") {
          const ids = d.cards.map(
            (ref) => p.deck[prompt!.candidates!.findIndex((c) => c.searchRef === ref)]!,
          );
          if (ids.length && n.toSource) {
            const host = board(p).findIndex((e) => top(e) === f.sourceCards[0]);
            if (host < 0 || !n.lookTop) throw Error("invalid top energy source");
            m.prepareEnergy(ids);
            m.attachNextEnergy(host, true);
            const drawn = m.takeRemainingTop(n.lookTop - ids.length);
            m.complete(result(ids.length + drawn, { selectedCards: ids }));
          } else if (ids.length) m.prepareEnergy(ids);
          else {
            const drawn = n.lookTop ? m.takeRemainingTop(n.lookTop) : 0;
            m.complete(result(drawn));
          }
        } else if (d?.kind === "select_target") {
          const attached = m.attachNextEnergy(Number(d.target.split("-").at(-1)), n.sameHost);
          if (attached) {
            const drawn = n.lookTop ? m.takeRemainingTop(n.lookTop - attached.length) : 0;
            m.complete(result(attached.length + drawn, { selectedCards: attached }));
          }
        } else throw Error("energy selection required");
        break;
      }
      case "pause":
        m.complete(result(1));
        if (s.config.rules.granular) return m.pause({ kind: "effect" });
        break;
      case "rps":
        if (s.window === "M" && !s.progress.borrowed && field(s, other(seat), "rps_block")) {
          m.complete(result(0));
          break;
        }
        return m.request({ kind: "rps", reward: n.reward, round: 1 });
      case "borrow": {
        const rival = s.players[other(seat)];
        const pool =
          n.from === "own_hand" ? p.hand : n.from === "rival_hand" ? rival.hand : rival.discard;
        const cards = pool.filter((id) => {
          const d = definition(s, id);
          return d.category === "trainer" && d.subtype === "supporter";
        });
        if (s.progress.borrowed) throw new Unresolved("nested supporter");
        if (n.from === "rival_hand" && s.window === "M" && field(s, other(seat), "rps_block"))
          throw new Unresolved("protected hand");
        if (!pool.length) {
          m.complete(result(0));
          break;
        }
        return m.request({ kind: "borrow", from: n.from, cards });
      }
      case "end_requirement":
        m.requireEnd(!!s.progress.borrowed || !has(s, p.active, n.match));
        m.complete(result(1));
        break;
      case "clear_conditions":
        m.clearConditions(p.active!);
        m.complete(result(1));
        break;
      case "clear_poison":
        m.clearPoison();
        m.complete(result(1));
        break;
      case "designate":
        return m.request({ kind: "designation" });
      case "discard_energy":
        if (energyIndices(s).length) return m.request({ kind: "discard_energy" });
        m.complete(result(0));
        break;
      case "force_tails":
        m.lock("tails");
        m.complete(result(1));
        break;
      case "trainer_lock":
        m.lock("trainer");
        m.complete(result(1));
        break;
      case "trainer_hand_lock":
      case "hand_play_lock":
        m.lock(n.kind === "hand_play_lock" ? "hand" : "trainer_hand");
        m.complete(result(1));
        break;
      case "delayed_knockout":
        m.modify({
          kind: "modifier",
          side: "opponent",
          modifier: {
            kind: "delayed_knockout",
            scope: "entity",
            duration: "until_end_of_opponent_next_turn",
            value: 1,
          },
        });
        m.complete(result(1));
        break;
      case "heal_team":
        m.complete(result(m.healTeam()));
        break;
      case "return_source_with_attachments":
        m.complete(result(m.returnSourceWithAttachments()));
        break;
      case "gx_survival":
        if (energyUnits(s, p.active!).length >= 4) m.lock("survival");
        m.complete(result(1));
        break;
      case "coins":
        m.beginCoins(n);
        if (!m.coins()) return;
        m.complete(result(1));
        break;
      case "return_bench":
        m.returnBench();
        m.complete(result(1));
        break;
      case "prize_swap":
        m.swapPrizes(n.i, n.j);
        m.complete(result(1));
        break;
      case "reset_prizes":
      case "restore_prizes":
        m.resetPrizes(n.kind === "restore_prizes");
        m.complete(result(1));
        break;
      case "transfer_energy":
        m.transfer();
        m.complete(result(1));
        break;
      case "return_opponent":
        m.returnOpponent();
        m.complete(result(1));
        break;
      case "modifier":
        m.modify(n);
        m.complete(result(1));
        break;
      case "extra_turn":
        m.queueExtra();
        m.complete(result(1));
        break;
      case "condition":
        m.condition(owner(seat, n.side), n.spec);
        m.complete(result(1));
        break;
      case "heal_all":
        m.heal();
        m.complete(result(1));
        break;
      case "attach_discard":
      case "detach":
        m.complete(result(m.attachmentEffect(n)));
        break;
      case "devolve": {
        const targets = board(s.players[other(seat)]).filter((e) => e.layers.length > 1);
        for (const e of targets) m.devolve(e, n.destination);
        m.complete(result(targets.length));
        break;
      }
      case "sequence":
      case "batch":
        child(n.nodes, n.iterationTarget, n.remainingIterationTargets);
        break;
      case "conditional":
        child(
          { has_hand: p.hand, has_deck: p.deck, has_bench: p.bench }[n.condition].length
            ? n.then
            : (n.otherwise ?? []),
        );
        break;
      case "dependent":
        child(
          f.locals[n.step]?.executed ? n.nodes : [],
          n.useSelectedTarget ? f.locals[n.step]?.selectedTargets?.[0] : f.iterationTarget,
        );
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
        m.beginCoins({ kind: "coins", count: 1 });
        if (!m.coins()) return;
        branch(m);
        break;
      case "optional":
      case "choose_one":
        if (!prompt && n.kind === "optional") {
          m.complete(result(0));
          break;
        }
        if (d?.kind !== "choose_option") throw Error("option required");
        if (n.kind === "optional" && d.option && n.usageGroup) m.acceptNamedTrigger(n.usageGroup);
        child(n.kind === "optional" ? (d.option ? n.nodes : []) : n.branches[d.option]!);
        break;
      case "choose_order":
        if (d?.kind !== "choose_order") throw Error("order required");
        child(d.order.map((i) => ({ kind: "sequence", nodes: n.branches[i]! })));
        break;
      case "select_cards":
      case "look_top":
      case "pay_discard_cost":
      case "pay_lost_zone_cost":
      case "search_deck":
      case "bench_from_discard":
      case "evolve_bench":
      case "recover_discard": {
        if (!prompt) {
          m.complete(result(0, { selectedCards: [] }));
          break;
        }
        if (
          d?.kind !== "select_cards" ||
          !prompt?.zone ||
          prompt.zone === "field" ||
          prompt.zone === "prizes" ||
          prompt.zone === "attachment"
        )
          throw Error("selection required");
        const { zone, candidates, options } = prompt;
        const pool =
          zone === "bench" ? p.bench.map(top) : s.players[prompt.targetSeat ?? seat][zone];
        const refs =
          zone === "hand" ? handRefs(s, seat) : (candidates?.map((c) => c.searchRef) ?? options);
        const cards = d.cards.map((r) => pool[refs.indexOf(r)]!);
        if (n.kind === "evolve_bench") {
          const evolved = m.selectEvolution(cards);
          if (evolved) m.complete(result(evolved.selectedCards.length, evolved));
          break;
        }
        if (n.kind === "bench_from_discard") {
          m.take(cards, n, prompt.targetSeat ?? seat);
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
            const revived = s.players[prompt.targetSeat ?? seat].bench.filter((e) =>
              cards.includes(top(e)),
            );
            child(
              revived.map((e, i) => ({
                kind: "sequence",
                nodes: n.onPlaced!,
                iterationTarget: e.id,
                remainingIterationTargets: revived.slice(i + 1).map((x) => x.id),
              })),
            );
            break;
          }
        }
        if (n.kind === "look_top") m.takeFromTop(cards, n);
        if (n.kind === "recover_discard") {
          m.reveal(cards);
          m.recover(cards, n.destination);
        }
        if (n.kind === "search_deck") {
          if (n.reveal) m.reveal(cards);
          m.take(cards, n);
        }
        if (isHandCost(n)) {
          m.discard(cards, true, n.kind === "pay_lost_zone_cost");
          if (
            f.returnTarget === "M" &&
            !isHandCost(f.nodes[f.stepIndex + 1]) &&
            p.hand.includes(f.sourceCards[0]!) &&
            definition(s, f.sourceCards[0]!).category === "trainer"
          )
            m.stageTrainer();
        }
        m.complete(
          result(cards.length, {
            selectedCards: cards,
            ...(n.kind === "select_cards" ? { executed: false, visibleChange: false } : {}),
            ...(isHandCost(n) ? { paidCards: cards, executed: false } : {}),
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
      case "swap_hand_deck_top":
      case "discard_hand_cards": {
        if (!prompt) {
          m.complete(result(0));
          break;
        }
        if (d?.kind !== "select_cards") throw Error("hand selection required");
        const cards = d.cards.map((ref) => p.hand[handRefs(s, seat).indexOf(ref)]!);
        if (n.kind === "swap_hand_deck_top") m.swapHandDeckTop(cards[0]!);
        else m.discard(cards);
        m.complete(result(cards.length, { selectedCards: cards }));
        break;
      }
      case "knock_out_opponent": {
        m.complete(result(Number(m.markOpponentKnockout())));
        break;
      }
      case "discard_hand": {
        const cards = p.hand.slice();
        m.discard(cards);
        m.complete(result(cards.length));
        break;
      }
      case "return_hand":
      case "draw_cards": {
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
                    ? Math.max(
                        0,
                        boardTraitCount(s, target, n.count.untilOwnTrait) - player.hand.length,
                      )
                    : prizes === n.count.whenRemaining
                      ? n.count.then
                      : n.count.otherwise;
          const actual = Math.min(amount, player.deck.length);
          m.draw(target, "effect", actual);
          count += actual;
        }
        m.complete(result(count));
        break;
      }
      case "select_target":
      case "return_pokemon":
      case "switch_active": {
        if (d?.kind !== "select_target") {
          m.complete(result(0, { selectedTargets: [] }));
          break;
        }
        const a = n.kind === "return_pokemon" ? seat : owner(seat, n.side),
          player = s.players[a],
          i = Number(d.target.split("-").at(-1));
        const target = board(player)[n.kind === "switch_active" && n.target === "active" ? 0 : i]!;
        const id = target.id;
        if (n.kind === "return_pokemon") {
          m.remove(seat, target, "hand");
          m.complete(result(1, { selectedTargets: [id] }));
          break;
        }
        if (n.kind === "select_target") {
          m.complete(result(0, { selectedTargets: [id] }));
          break;
        }
        const ok = m.swap(
          a,
          i - 1,
          n.target,
          f.window === "A5"
            ? "attack"
            : definition(s, f.sourceCards[0]!).category === "pokemon"
              ? "ability"
              : "trainer",
          n.healOutgoing,
        );
        m.complete(result(Number(ok), { blocked: !ok, selectedTargets: [id] }));
        break;
      }
      case "allocate_damage_counters": {
        const a = other(seat),
          recipients = n.zone === "board" ? board(s.players[a]) : s.players[a].bench;
        const allocations = d?.kind === "allocate_counters" ? d.allocations : [];
        const count = allocations.reduce(
          (sum, x, i) => sum + m.placeCounters(a, recipients[i]!, x),
          0,
        );
        m.complete(
          result(count, {
            blocked: count < allocations.reduce((a, b) => a + b, 0),
            selectedTargets: recipients.filter((_, i) => allocations[i]).map((e) => e.id),
          }),
        );
        break;
      }
      case "move_counters_from_each": {
        if (d?.kind === "select_target") {
          const target = board(s.players[other(seat)])[Number(d.target.split("-").at(-1))]!;
          const { count, blocked } = m.moveCountersFromEach(target, n.max);
          m.complete(result(count, { selectedTargets: [target.id], blocked }));
        } else m.complete(result(0));
        break;
      }
      case "move_counters": {
        if (d?.kind === "select_target") {
          m.selectTransferTarget(Number(d.target.split("-").at(-1)));
        } else if (d?.kind === "choose_option") {
          m.complete(result(d.option, m.moveCounters(d.option)));
        } else m.complete(result(0));
        break;
      }
      case "knock_out_source":
        m.markSourceKnockout(f.sourceCards[0]!);
        m.complete(result(1));
        break;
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
      default:
        n satisfies never;
        throw new Unresolved("unknown effect");
    }
  }
}
