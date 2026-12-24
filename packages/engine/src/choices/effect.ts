import { canAttachEnergy } from "../modifiers/index.js";
import { other } from "../domain/content.js";
import type { MatchState, PlayerPrompt, Decision } from "../state/model.js";
import { board, definition, evolvesFrom, handRefs, pokemon, top } from "../state/queries.js";
import { targetPrompt } from "./target.js";
import {
  evolutionFromDeckEligible,
  effectEnergyHosts,
  effectEnergyMatch,
  energyAttribute,
} from "./filters.js";
import { fitsCardSelection } from "./selection.js";
import { getEffectHandler } from "../effects/handlers/registry.js";
import { indices } from "../effects/handlers/shared.js";
export { targetPrompt } from "./target.js";
export { owner } from "../effects/handlers/shared.js";
export function effectPrompt(s: MatchState, issuing = false): PlayerPrompt | null {
  const f = s.stack.at(-1)!,
    n = f.nodes[f.stepIndex]!,
    seat = f.controller,
    p = s.players[seat];
  const handler = getEffectHandler(n.kind);
  const actor = handler?.promptActor ? handler.promptActor(s, f, n) : seat;
  const generation = s.observerPromptSeq[actor] + Number(issuing);
  const base = { generation, seat: actor, max: 1 };
  if (handler)
    return handler.prompt?.({ s, frame: f, seat, actor, issuing, generation, base }, n) ?? null;
  switch (n.kind) {
    case "attach_deck_energy": {
      const hosts = board(p);
      const matchesHost = (i: number) =>
        (!f.iterationTarget || f.iterationTarget === hosts[i]!.id) &&
        (!n.toSource || top(hosts[i]!) === f.sourceCards[0]) &&
        (!n.namePrefix || definition(s, top(hosts[i]!)).name.startsWith(n.namePrefix)) &&
        (!n.hostTrait || pokemon(s, hosts[i]!).ruleTags?.includes(n.hostTrait));
      const accepts = (i: number, card: (typeof p.deck)[number]) =>
        matchesHost(i) && canAttachEnergy(s, hosts[i]!, definition(s, card), "deck");
      if (f.pendingEnergy) {
        const prompt = targetPrompt(s, seat, generation, seat, "attach_energy");
        const { cards, next } = f.pendingEnergy;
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
    }
    case "attach_effect_energy": {
      const hosts = effectEnergyHosts(s, seat, n, f.sourceCards[0], f.iterationTarget);
      const accepts = (i: number, card: (typeof p.hand)[number]) =>
        hosts.includes(i) && canAttachEnergy(s, board(p)[i]!, definition(s, card), n.zone);
      if (f.pendingEnergy) {
        const prompt = targetPrompt(s, seat, generation, seat, "attach_energy");
        const { cards, next } = f.pendingEnergy;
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
    }
    case "evolve_bench": {
      const plan = f.evolution;
      if (!p.bench.length || !p.deck.length) return null;
      const zone = plan ? "deck" : "bench";
      const targetBench = plan
        ? p.bench.findIndex((e) => e.id === plan.targets[plan.choices.length])
        : undefined;
      const pool = plan ? p.deck : p.bench.map(top);
      const candidates = pool.map((id, i) => ({
        searchRef: [zone, seat, generation, p.deckEpoch, i].join("-"),
        print: s.instances[id]!.printId,
      }));
      const options = candidates.flatMap(({ searchRef }, i) => {
        if (!plan) return [searchRef];
        const id = pool[i]!;
        return !plan.choices.includes(id) && evolvesFrom(s, p.bench[targetBench!]!, id)
          ? [searchRef]
          : [];
      });
      return {
        ...base,
        kind: "select_cards",
        zone,
        candidates,
        options,
        filterDesc: plan ? "evolve_from_deck" : "evolve_bench",
        ...(targetBench === undefined ? {} : { targetBench }),
        min: plan ? 0 : 1,
        max: plan ? Math.min(1, options.length) : Math.min(n.max, pool.length),
        allowZero: !!plan,
        uniqueEntities: true,
      };
    }
    case "evolve_from_deck": {
      if (!f.evolution) {
        const prompt = targetPrompt(s, seat, generation, seat, "evolve_from_deck_target");
        prompt.options = prompt.options.filter((_, i) =>
          evolutionFromDeckEligible(s, seat, board(p)[i]!, n),
        );
        return prompt.options.length ? prompt : null;
      }
      const host = board(p).find((e) => e.id === f.evolution!.targets[0])!;
      const candidates = p.deck.map((card, i) => ({
        searchRef: ["deck", seat, generation, p.deckEpoch, i].join("-"),
        print: s.instances[card]!.printId,
      }));
      const options = candidates
        .filter(
          (_, i) =>
            evolvesFrom(s, host, p.deck[i]!) &&
            definition(s, p.deck[i]!).ruleTags?.includes(n.trait),
        )
        .map((c) => c.searchRef);
      return {
        ...base,
        kind: "select_cards",
        zone: "deck",
        candidates,
        options,
        min: 0,
        max: Math.min(1, options.length),
        allowZero: true,
        filterDesc: "evolve_from_deck",
      };
    }
    case "move_counters": {
      if (!f.transfer) {
        const prompt = targetPrompt(s, seat, generation, seat, "counter_source", true);
        return prompt.options.length ? prompt : null;
      }
      if (!f.transfer.to) return targetPrompt(s, seat, generation, other(seat), "counter_target");
      const e = board(p).find((host) => host.id === f.transfer?.from)!;
      return {
        ...base,
        kind: "choose_option",
        reason: "counter_count",
        options: indices(Math.min(n.max, e.damageCounters)).map((i) => i + 1),
      };
    }
    case "move_counters_from_each": {
      return board(p).some((e) => e.damageCounters)
        ? targetPrompt(s, seat, generation, other(seat), "counter_target_all")
        : null;
    }
    default:
      return null;
  }
}
export function validEffectChoice(p: PlayerPrompt, d: Decision) {
  switch (d.kind) {
    case "select_cards":
      return Array.isArray(d.cards) && fitsCardSelection(p, d.cards);
    case "choose_order": {
      const xs = d.order;
      return (
        Array.isArray(xs) &&
        xs.length >= (p.min ?? p.max) &&
        xs.length <= p.max &&
        new Set(xs).size === xs.length &&
        [...xs].every((x) => p.options.includes(x))
      );
    }
    case "allocate_counters": {
      if (
        !Array.isArray(d.allocations) ||
        d.allocations.length !== p.options.length ||
        !Array.from(d.allocations).every(
          (x) =>
            Number.isSafeInteger(x) &&
            x >= 0 &&
            x <= (p.maxPerTarget ?? p.max) &&
            (!p.fixedPerTarget || x === 0 || x === p.fixedPerTarget),
        )
      )
        return false;
      const total = d.allocations.reduce((a, b) => a + b, 0);
      return p.allowZero ? total <= p.total! : total === p.total;
    }
    case "select_target":
      return p.options.includes(d.target);
    case "choose_option":
      return p.options.includes(d.option);
    default:
      return false;
  }
}
