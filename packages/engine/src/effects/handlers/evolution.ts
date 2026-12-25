import type { MatchState } from "../../state/model.js";
import type { ResolutionFrame } from "../../resolution/frame.js";
import { evolutionFromDeckEligible } from "../../choices/filters.js";
import { board, definition, evolvesFrom, top } from "../../state/queries.js";
import {
  defineHandler,
  type NodeOf,
  type EffectPromptContext,
  type EffectExecContext,
} from "./types.js";
import { cardPrompt, selectedCards } from "./shared.js";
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

type Evolution = NodeOf<"evolve_bench" | "evolve_from_deck">;
function promptEvolution(
  { s, seat, frame: f, generation, base }: EffectPromptContext,
  n: Evolution,
) {
  const p = s.players[seat],
    bench = n.kind === "evolve_bench";
  const plan = f.stepState?.kind === n.kind ? f.stepState : undefined;
  if (bench && (!p.bench.length || !p.deck.length)) return null;
  if (!bench && !plan) {
    const prompt = targetPrompt(s, seat, generation, seat, "evolve_from_deck_target");
    prompt.options = prompt.options.filter((_, i) =>
      evolutionFromDeckEligible(s, seat, board(p)[i]!, n),
    );
    return prompt.options.length ? prompt : null;
  }
  const zone = plan ? "deck" : "bench";
  const pool = plan ? p.deck : p.bench.map(top);
  const target = plan?.targets[plan.choices.length];
  const host = board(p).find((e) => e.id === target);
  const candidates = pool.map((id, i) => ({
    searchRef: [zone, seat, generation, p.deckEpoch, i].join("-"),
    print: s.instances[id]!.printId,
  }));
  const options = candidates.flatMap(({ searchRef }, i) => {
    const id = pool[i]!;
    return !plan ||
      (host &&
        !plan.choices.includes(id) &&
        evolvesFrom(s, host, id) &&
        (bench || definition(s, id).ruleTags?.includes(n.trait)))
      ? [searchRef]
      : [];
  });
  return cardPrompt(
    base,
    zone,
    plan ? "evolve_from_deck" : "evolve_bench",
    options,
    {
      min: plan ? 0 : 1,
      max: plan ? Math.min(1, options.length) : Math.min(bench ? n.max : 1, pool.length),
    },
    {
      candidates,
      allowZero: !!plan,
      ...(bench
        ? {
            uniqueEntities: true,
            ...(plan ? { targetBench: p.bench.findIndex((e) => e.id === target) } : {}),
          }
        : {}),
    },
  );
}
function executeEvolution(
  { m, s, seat, prompt, answer: d, result }: EffectExecContext,
  n: Evolution,
) {
  if (d?.kind === "select_target") {
    m.planEvolution(Number(d.target.split("-").at(-1)));
    return;
  }
  if (!prompt || d?.kind !== "select_cards") {
    m.complete(result(0, n.kind === "evolve_bench" ? { selectedCards: [] } : {}));
    return;
  }
  const evolved = m.selectEvolution(selectedCards(s, seat, prompt, d), n.kind);
  if (evolved || n.kind === "evolve_from_deck")
    m.complete(result(evolved?.selectedCards.length ?? 0, evolved));
}

export const evolutionHandlers = [
  defineHandler("evolve_bench", {
    prompt: promptEvolution,
    execute: executeEvolution,
    validateStepState: validEvolution,
  }),
  defineHandler("evolve_from_deck", {
    prompt: promptEvolution,
    execute: executeEvolution,
    validateStepState: validEvolution,
  }),
] as const;
