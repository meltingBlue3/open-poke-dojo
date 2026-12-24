import { canAttachEnergy } from "../../modifiers/index.js";
import type { SeatId } from "../../domain/content.js";
import type { CardInstanceId } from "../../domain/identity.js";
import type { MatchState, PlayerPrompt } from "../../state/model.js";
import type { ResolutionFrame } from "../../resolution/frame.js";
import { effectEnergyHosts, effectEnergyMatch, energyAttribute } from "../../choices/filters.js";
import { board, definition, handRefs, pokemon, top } from "../../state/queries.js";
import { defineHandler, type NodeOf, type EffectPromptMeta } from "./types.js";
import { targetPrompt } from "../../choices/target.js";

function validPlan(cards: CardInstanceId[], next: number, max: number) {
  return (
    Number.isSafeInteger(next) &&
    next >= 0 &&
    next < cards.length &&
    cards.length <= max &&
    new Set(cards).size === cards.length
  );
}
function energyPromptMeta(
  s: MatchState,
  frame: ResolutionFrame,
  prompt: PlayerPrompt,
  seat: SeatId,
  n: NodeOf<"attach_deck_energy" | "attach_effect_energy">,
): EffectPromptMeta | void {
  const plan = frame.stepState;
  if (
    prompt.kind !== "select_target" ||
    prompt.reason !== "attach_energy" ||
    seat !== frame.controller ||
    (plan?.kind !== "attach_deck_energy" && plan?.kind !== "attach_effect_energy") ||
    plan.kind !== n.kind
  )
    return;
  if (!n.sameHost || plan.cards.length === 1)
    return { kind: "energy", energyPrint: s.instances[plan.cards[plan.next]!]!.printId };
}
export const energyAttachHandlers = [
  defineHandler("attach_deck_energy", {
    prompt({ s, seat, frame: f, generation, base }, n) {
      const p = s.players[seat];
      const hosts = board(p);
      const matchesHost = (i: number) =>
        (!f.iterationTarget || f.iterationTarget === hosts[i]!.id) &&
        (!n.toSource || top(hosts[i]!) === f.sourceCards[0]) &&
        (!n.namePrefix || definition(s, top(hosts[i]!)).name.startsWith(n.namePrefix)) &&
        (!n.hostTrait || pokemon(s, hosts[i]!).ruleTags?.includes(n.hostTrait));
      const accepts = (i: number, card: (typeof p.deck)[number]) =>
        matchesHost(i) && canAttachEnergy(s, hosts[i]!, definition(s, card), "deck");
      if (f.stepState?.kind === "attach_deck_energy") {
        const prompt = targetPrompt(s, seat, generation, seat, "attach_energy");
        const { cards, next } = f.stepState;
        prompt.options = prompt.options.filter(
          (_, i) =>
            (n.sameHost ? cards.slice(next) : [cards[next]!]).every((card) => accepts(i, card)) &&
            (!n.distinctTargets ||
              !hosts[i]!.attachments.some((attachment) =>
                cards.slice(0, next).includes(attachment.card),
              )),
        );
        return prompt;
      }
      const pool = n.lookTop ? p.deck.slice(0, n.lookTop) : p.deck;
      const attributes = pool.map((id) => energyAttribute(definition(s, id), n));
      const candidates = pool.map((id, i) => ({
        searchRef: ["deck", seat, generation, p.deckEpoch, i].join("-"),
        print: s.instances[id]!.printId,
        ...(n.distinctAttributes && attributes[i] !== undefined
          ? { bucket: "energy_" + attributes[i] }
          : {}),
      }));
      const options = candidates.flatMap(({ searchRef }, i) =>
        attributes[i] !== undefined && hosts.some((_, j) => accepts(j, pool[i]!))
          ? [searchRef]
          : [],
      );
      return {
        ...base,
        kind: "select_cards",
        zone: "deck",
        filterDesc: n.lookTop
          ? "attach_top_energy"
          : n.distinctAttributes
            ? "attach_distinct_energy"
            : n.specialOnly
              ? "attach_special_energy"
              : n.anyEnergy
                ? "attach_any_energy"
                : "attach_deck_energy",
        max: Math.min(
          n.max,
          options.length,
          n.distinctAttributes ? new Set(attributes.filter(Boolean)).size : n.max,
          n.distinctTargets ? hosts.filter((_, i) => matchesHost(i)).length : n.max,
        ),
        min: 0,
        allowZero: true,
        uniqueEntities: true,
        candidates,
        options,
      };
    },
    execute({ m, s, seat, frame: f, prompt, answer: d, result }, n) {
      const p = s.players[seat];
      if (d?.kind === "select_cards") {
        const ids = d.cards.map(
          (ref) => p.deck[prompt!.candidates!.findIndex((c) => c.searchRef === ref)]!,
        );
        if (ids.length && n.toSource) {
          const host = board(p).findIndex((e) => top(e) === f.sourceCards[0]);
          if (host < 0 || !n.lookTop) throw Error("invalid top energy source");
          m.prepareEnergy(ids, "attach_deck_energy");
          m.attachNextEnergy(host, true);
          const drawn = m.takeRemainingTop(n.lookTop - ids.length);
          m.complete(result(ids.length + drawn, { selectedCards: ids }));
        } else if (ids.length) m.prepareEnergy(ids, "attach_deck_energy");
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
    },
    validateStepState(s, f, n) {
      const plan = f.stepState;
      if (plan?.kind !== "attach_deck_energy") return false;
      const { cards, next } = plan;
      const p = s.players[f.controller];
      return (
        !n.toSource &&
        validPlan(cards, next, n.max) &&
        (!n.sameHost || next === 0) &&
        (!n.distinctTargets ||
          board(p).filter((host) =>
            host.attachments.some((a) => cards.slice(0, next).includes(a.card)),
          ).length === next) &&
        (!n.distinctAttributes ||
          new Set(cards.map((id) => energyAttribute(definition(s, id), n))).size ===
            cards.length) &&
        (!n.sameHost ||
          board(p).some(
            (host) =>
              (!n.namePrefix || pokemon(s, host).name.startsWith(n.namePrefix)) &&
              (!n.hostTrait || pokemon(s, host).ruleTags?.includes(n.hostTrait)) &&
              cards.every((id) => canAttachEnergy(s, host, definition(s, id), "deck")),
          )) &&
        cards.every((id, i) => {
          if (
            i >= next
              ? !(n.lookTop ? p.deck.slice(0, n.lookTop - next) : p.deck).includes(id)
              : !board(p).some(
                  (host) =>
                    (!n.namePrefix ||
                      definition(s, host.layers.at(-1)!.card).name.startsWith(n.namePrefix)) &&
                    (!n.hostTrait || pokemon(s, host).ruleTags?.includes(n.hostTrait)) &&
                    canAttachEnergy(s, host, definition(s, id), "deck") &&
                    host.attachments.some((a) => a.card === id),
                )
          )
            return false;
          return energyAttribute(definition(s, id), n) !== undefined;
        })
      );
    },
    projectPromptMeta: energyPromptMeta,
  }),
  defineHandler("attach_effect_energy", {
    prompt({ s, seat, frame: f, generation, base }, n) {
      const p = s.players[seat];
      const hosts = effectEnergyHosts(s, seat, n, f.sourceCards[0], f.iterationTarget);
      const accepts = (i: number, card: (typeof p.hand)[number]) =>
        hosts.includes(i) && canAttachEnergy(s, board(p)[i]!, definition(s, card), n.zone);
      if (f.stepState?.kind === "attach_effect_energy") {
        const prompt = targetPrompt(s, seat, generation, seat, "attach_energy");
        const { cards, next } = f.stepState;
        prompt.options = prompt.options.filter((_, i) =>
          (n.sameHost ? cards.slice(next) : [cards[next]!]).every((card) => accepts(i, card)),
        );
        return prompt;
      }
      const pool = p[n.zone];
      const candidates = pool.map((id, i) => ({
        searchRef:
          n.zone === "hand" ? handRefs(s, seat)[i]! : ["discard", seat, generation, i].join("-"),
        print: s.instances[id]!.printId,
      }));
      const options = candidates.flatMap(({ searchRef }, i) =>
        effectEnergyMatch(definition(s, pool[i]!), n) &&
        hosts.some((host) => accepts(host, pool[i]!))
          ? [searchRef]
          : [],
      );
      if (!options.length) return null;
      let max = Math.min(n.max, options.length);
      let min = Math.min(max, n.min ?? (n.optional ? 0 : max));
      let requiredCardGroup: PlayerPrompt["requiredCardGroup"];
      // A simultaneous revival can attach up to the printed cap to each of
      // two newcomers. Preserve every globally feasible allocation, including
      // splitting scarce Energy across both, without allowing avoidable misses.
      if (n.target === "iteration" && f.remainingIterationTargets?.length) {
        const next = f.remainingIterationTargets[0]!;
        const laterHosts = effectEnergyHosts(s, seat, n, f.sourceCards[0], next);
        const later = candidates.flatMap(({ searchRef }, i) =>
          effectEnergyMatch(definition(s, pool[i]!), n) &&
          laterHosts.some((host) =>
            canAttachEnergy(s, board(p)[host]!, definition(s, pool[i]!), n.zone),
          )
            ? [searchRef]
            : [],
        );
        const onlyHere = options.filter((ref) => !later.includes(ref));
        // Maximum bipartite assignment with at most two fixed hosts. Besides
        // the shared cap there are per-host and union capacity bounds.
        const best = Math.min(
          n.max * 2,
          new Set([...options, ...later]).size,
          n.max + options.length,
          n.max + later.length,
        );
        min = Math.max(0, best - Math.min(n.max, later.length));
        max = Math.min(max, best);
        // A first-host exclusive card cannot be left for the second candidate.
        const needExclusive = Math.max(0, best - later.length);
        if (needExclusive) requiredCardGroup = { options: onlyHere, min: needExclusive };
      }
      return {
        ...base,
        kind: "select_cards",
        zone: n.zone,
        filterDesc: n.kind,
        ...(n.target === "iteration" && hosts[0] !== undefined
          ? { targetBench: hosts[0] - 1 }
          : {}),
        ...(requiredCardGroup ? { requiredCardGroup } : {}),
        min,
        max,
        ...(min === 0 ? { allowZero: true } : min === max ? { exact: max } : {}),
        candidates,
        options,
        uniqueEntities: true,
      };
    },
    execute({ m, s, seat, frame: f, prompt, answer: d, result }, n) {
      const p = s.players[seat];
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
        } else m.prepareEnergy(cards, "attach_effect_energy");
      } else if (d?.kind === "select_target") {
        const attached = m.attachNextEffectEnergy(
          Number(d.target.split("-").at(-1)),
          n.zone,
          n.sameHost,
        );
        if (attached) m.complete(result(attached.length, { selectedCards: attached }));
      } else throw Error("energy selection required");
    },
    validateStepState(s, f, n) {
      const plan = f.stepState;
      if (plan?.kind !== "attach_effect_energy") return false;
      const { cards, next } = plan;
      const p = s.players[f.controller];
      const slots = effectEnergyHosts(s, f.controller, n, f.sourceCards[0], f.iterationTarget);
      return (
        Number.isSafeInteger(next) &&
        next >= 0 &&
        next < cards.length &&
        cards.length <= n.max &&
        new Set(cards).size === cards.length &&
        cards.every(
          (id, i) =>
            effectEnergyMatch(definition(s, id), n) &&
            (i >= next
              ? p[n.zone].includes(id) &&
                slots.some((slot) => canAttachEnergy(s, board(p)[slot]!, definition(s, id), n.zone))
              : slots.some((slot) => board(p)[slot]!.attachments.some((a) => a.card === id))),
        )
      );
    },
    projectPromptMeta: energyPromptMeta,
  }),
] as const;
