import { other } from "../domain/content.js";
import type { Decision } from "../state/model.js";
import type { EffectNode, StepResult } from "../resolution/frame.js";
import { effectEnergyHosts } from "../choices/filters.js";
import { board, top } from "../state/queries.js";
import { Unresolved, executingAttack } from "../modifiers/rules.js";
import type { Mutation } from "./mutate.js";
import { getEffectHandler, type RegisteredEffectNode } from "./handlers/registry.js";
import { checkpoint } from "../checkpoints/knockout.js";
import { endTurn } from "../lifecycle/turn.js";
import { hit } from "../lifecycle/attack.js";
import { effectPrompt } from "../choices/effect.js";
import { selectedCards } from "./handlers/shared.js";
function result(actualCount: number, extra: Partial<StepResult> = {}): StepResult {
  return {
    actualCount,
    executed: actualCount > 0,
    visibleChange: actualCount > 0,
    blocked: false,
    ...extra,
  };
}
export { branch } from "./handlers/control.js";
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
    const handler = getEffectHandler(n.kind);
    if (handler) {
      const outcome = handler.execute(
        { m, s, frame: f, seat, prompt, answer: d, result, child },
        n,
      );
      if (outcome === "yield") return;
      continue;
    }
    switch (n.kind) {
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
      case "evolve_bench": {
        if (!prompt) {
          m.complete(result(0, { selectedCards: [] }));
          break;
        }
        const evolved = m.selectEvolution(selectedCards(s, seat, prompt, d));
        if (evolved) m.complete(result(evolved.selectedCards.length, evolved));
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
      case "move_counters": {
        if (d?.kind === "select_target") {
          m.selectTransferTarget(Number(d.target.split("-").at(-1)));
        } else if (d?.kind === "choose_option") {
          m.complete(result(d.option, m.moveCounters(d.option)));
        } else m.complete(result(0));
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
      default:
        // Registered effects already dispatched above; all other kinds are exhaustive here.
        n satisfies RegisteredEffectNode;
        throw new Unresolved("unknown effect");
    }
  }
}
