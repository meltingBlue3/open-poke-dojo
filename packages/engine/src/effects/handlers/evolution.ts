import type { MatchState } from "../../state/model.js";
import type { ResolutionFrame } from "../../resolution/frame.js";
import { evolutionFromDeckEligible } from "../../choices/filters.js";
import { board, definition, evolvesFrom, top } from "../../state/queries.js";
import { defineHandler, type NodeOf } from "./types.js";
import { selectedCards } from "./shared.js";
import { targetPrompt } from "../../choices/target.js";

function validEvolution(
  s: MatchState,
  f: ResolutionFrame,
  n: NodeOf<"evolve_bench" | "evolve_from_deck">,
) {
  const plan = f.stepState;
  if ((plan?.kind !== "evolve_bench" && plan?.kind !== "evolve_from_deck") || plan.kind !== n.kind)
    return false;
  const { targets, choices } = plan,
    p = s.players[f.controller];
  const cards = choices.filter((id) => id !== null);
  return (
    targets.length > 0 &&
    targets.length <= (n.kind === "evolve_bench" ? n.max : 1) &&
    new Set(targets).size === targets.length &&
    choices.length < targets.length &&
    new Set(cards).size === cards.length &&
    targets.every((target, i) => {
      const host = (n.kind === "evolve_bench" ? p.bench : board(p)).find((e) => e.id === target);
      const card = choices[i];
      return (
        !!host &&
        (n.kind !== "evolve_from_deck" || evolutionFromDeckEligible(s, f.controller, host, n)) &&
        (i >= choices.length ||
          card === null ||
          (!!card && p.deck.includes(card) && evolvesFrom(s, host, card)))
      );
    })
  );
}

export const evolutionHandlers = [
  defineHandler("evolve_bench", {
    prompt({ s, seat, frame: f, generation, base }, n) {
      const p = s.players[seat];
      const plan = f.stepState?.kind === "evolve_bench" ? f.stepState : undefined;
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
    },
    execute({ m, s, seat, prompt, answer: d, result }) {
      if (!prompt) {
        m.complete(result(0, { selectedCards: [] }));
        return;
      }
      const evolved = m.selectEvolution(selectedCards(s, seat, prompt, d), "evolve_bench");
      if (evolved) m.complete(result(evolved.selectedCards.length, evolved));
    },
    validateStepState: validEvolution,
  }),
  defineHandler("evolve_from_deck", {
    prompt({ s, seat, frame: f, generation, base }, n) {
      const p = s.players[seat];
      if (f.stepState?.kind !== "evolve_from_deck") {
        const prompt = targetPrompt(s, seat, generation, seat, "evolve_from_deck_target");
        prompt.options = prompt.options.filter((_, i) =>
          evolutionFromDeckEligible(s, seat, board(p)[i]!, n),
        );
        return prompt.options.length ? prompt : null;
      }
      const target = f.stepState.targets[0];
      const host = board(p).find((e) => e.id === target)!;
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
    },
    execute({ m, s, seat, prompt, answer: d, result }) {
      const p = s.players[seat];
      if (d?.kind === "select_target") {
        m.planEvolution(Number(d.target.split("-").at(-1)));
        return;
      }
      if (d?.kind !== "select_cards") {
        m.complete(result(0));
        return;
      }
      const cards = d.cards.map(
        (r) => p.deck[prompt!.candidates!.findIndex((c) => c.searchRef === r)]!,
      );
      const evolved = m.selectEvolution(cards, "evolve_from_deck");
      m.complete(result(evolved?.selectedCards.length ?? 0, evolved));
    },
    validateStepState: validEvolution,
  }),
] as const;
