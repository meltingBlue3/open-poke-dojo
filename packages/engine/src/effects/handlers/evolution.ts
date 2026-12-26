import { boardOps, flowOps } from "../operations.js";
import type { Position } from "../../state/model.js";
import type { CardInstanceId } from "../../domain/identity.js";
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
  s: Position,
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
    targets.length <= (n.max ?? 1) &&
    new Set(targets).size === targets.length &&
    choices.length < targets.length &&
    new Set(cards).size === cards.length &&
    targets.every((target, i) => {
      const host = (n.kind === "evolve_bench" ? p.bench : board(p)).find((e) => e.id === target);
      const card = choices[i];
      return (
        !!host &&
        (n.kind !== "evolve_from_deck" ||
          (evolutionFromDeckEligible(s, f.controller, host, n) &&
            (n.target !== "source" || top(host) === f.sourceCards[0]))) &&
        (i >= choices.length ||
          card === null ||
          (!!card && p.deck.includes(card) && matchesEvolution(s, host, card, n)))
      );
    })
  );
}

type Evolution = NodeOf<"evolve_bench" | "evolve_from_deck">;
function matchesEvolution(
  s: Position,
  host: ReturnType<typeof board>[number],
  card: Parameters<typeof definition>[1],
  n: Evolution,
) {
  return (
    evolvesFrom(s, host, card) &&
    (n.kind === "evolve_bench" || !n.trait || definition(s, card).ruleTags?.includes(n.trait))
  );
}
function evolutionPlan({ s, frame: f, seat }: EffectPromptContext, n: Evolution) {
  if (f.stepState?.kind === n.kind) return f.stepState;
  if (n.kind !== "evolve_from_deck" || n.target !== "source") return;
  const source = board(s.players[seat]).find((e) => top(e) === f.sourceCards[0]);
  if (source && evolutionFromDeckEligible(s, seat, source, n))
    return { targets: [source.id], choices: [] as (CardInstanceId | null)[] };
}
function promptBoard(
  { s, seat, generation, base }: EffectPromptContext,
  n: NodeOf<"evolve_from_deck">,
) {
  const hosts = board(s.players[seat]);
  const prompt = targetPrompt(s, seat, generation, seat, "evolve_from_deck_target");
  const options = prompt.options
    .filter((_, i) => evolutionFromDeckEligible(s, seat, hosts[i]!, n))
    .map(String);
  if (!options.length) return null;
  if ((n.max ?? 1) === 1) return { ...prompt, options };
  const candidates = options.map((searchRef) => {
    const host = Number(searchRef.split("-").at(-1));
    return { searchRef, print: s.instances[top(hosts[host]!)]!.printId, owner: seat, host };
  });
  return cardPrompt(
    base,
    "field",
    "evolve_from_deck_target",
    options,
    { min: 1, max: Math.min(n.max!, options.length) },
    { candidates },
  );
}
function promptEvolution(ctx: EffectPromptContext, n: Evolution) {
  const { s, seat, generation, base } = ctx,
    p = s.players[seat],
    bench = n.kind === "evolve_bench";
  const plan = evolutionPlan(ctx, n);
  if (!p.deck.length || (bench && !p.bench.length)) return null;
  if (!bench && !plan) return n.target === "source" ? null : promptBoard(ctx, n);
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
    return !plan || (host && !plan.choices.includes(id) && matchesEvolution(s, host, id, n))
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
      max: plan ? Math.min(1, options.length) : Math.min(n.max ?? 1, pool.length),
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
  { tx, s, seat, frame: f, prompt, answer: d, result }: EffectExecContext,
  n: Evolution,
) {
  if (d?.kind === "select_target") {
    boardOps.planEvolution(tx, Number(d.target.split("-").at(-1)));
    return;
  }
  if (!prompt || d?.kind !== "select_cards") {
    flowOps.complete(tx, result(0, n.kind === "evolve_bench" ? { selectedCards: [] } : {}));
    return;
  }
  if (prompt.zone === "field") {
    boardOps.planEvolution(
      tx,
      d.cards.map((ref) => Number(ref.split("-").at(-1))),
    );
    return;
  }
  if (n.kind === "evolve_from_deck" && n.target === "source" && !f.stepState)
    boardOps.planEvolution(
      tx,
      board(s.players[seat]).findIndex((e) => top(e) === f.sourceCards[0]),
    );
  const evolved = boardOps.selectEvolution(tx, selectedCards(s, seat, prompt, d), n.kind);
  if (evolved) flowOps.complete(tx, result(evolved.selectedCards.length, evolved));
}

export const evolutionHandlers = Object.freeze([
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
] as const);
