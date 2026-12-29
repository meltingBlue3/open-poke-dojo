import { canLeaveDiscard } from "../../modifiers/protection.js";
import { attachmentOps, flowOps, zonesOps } from "../operations.js";
import { canAttachEnergy } from "../../modifiers/index.js";
import type { SeatId } from "../../domain/content.js";
import type { CardInstanceId } from "../../domain/identity.js";
import type { InPlayEntityRecord, Position, PlayerPrompt } from "../../state/model.js";
import type { ResolutionFrame } from "../../resolution/frame.js";
import { matchesDeckEnergyHost } from "../../choices/deck-energy.js";
import { energyAttribute, effectEnergyHosts, effectEnergyMatch } from "../../choices/filters.js";
import { allocationLimit, energyAllocation, energyTargets } from "../../choices/selection.js";
import { board, definition, handRefs, isSourceHost, top } from "../../state/queries.js";
import {
  type NodeOf,
  type EffectPromptContext,
  type EffectExecContext,
  type EffectPromptMeta,
  defineHandler,
} from "./types.js";
import { targetPrompt } from "../../choices/target.js";
import { cardPrompt, selectedCards } from "./shared.js";

type DeckEnergy = NodeOf<"attach_deck_energy">;
type EnergyNode = NodeOf<"attach_deck_energy" | "attach_effect_energy">;

function hostMatches(s: Position, f: ResolutionFrame, n: DeckEnergy, host: InPlayEntityRecord) {
  return (
    (!f.iterationTarget || host.id === f.iterationTarget) &&
    (!n.toSource || isSourceHost(host, f.sourceCards[0])) &&
    (!n.namePrefix || definition(s, top(host)).name.startsWith(n.namePrefix)) &&
    matchesDeckEnergyHost(s, f.controller, n, host)
  );
}
function allocationMode(n: EnergyNode) {
  return n.sameHost
    ? "same"
    : n.kind === "attach_deck_energy" && n.distinctTargets
      ? "distinct"
      : undefined;
}
function energyGraph(
  s: Position,
  f: ResolutionFrame,
  n: EnergyNode,
  cards: CardInstanceId[],
  iteration = f.iterationTarget,
) {
  const hosts = board(s.players[f.controller]);
  const slots =
    n.kind === "attach_deck_energy"
      ? hosts.flatMap((host, i) => (hostMatches(s, f, n, host) ? [i] : []))
      : effectEnergyHosts(s, f.controller, n, f.sourceCards[0], iteration);
  const zone = n.kind === "attach_deck_energy" ? "deck" : n.zone;
  return cards.map((card) => {
    if (zone === "discard" && !canLeaveDiscard(s, card, "play")) return [];
    const d = definition(s, card);
    const match =
      n.kind === "attach_deck_energy"
        ? energyAttribute(d, n) !== undefined
        : effectEnergyMatch(d, n);
    return match ? slots.filter((i) => canAttachEnergy(s, hosts[i]!, d, zone)) : [];
  });
}
function targetSlots(s: Position, f: ResolutionFrame, n: EnergyNode) {
  const plan = f.stepState;
  if (plan?.kind !== "attach_deck_energy" && plan?.kind !== "attach_effect_energy") return [];
  const { cards, next } = plan;
  const graph = energyGraph(s, f, n, cards.slice(next));
  const mode = allocationMode(n);
  if (mode !== "distinct") return energyTargets(graph, mode);
  const hosts = board(s.players[f.controller]);
  const used = hosts.map((host) =>
    host.attachments.some((a) => cards.slice(0, next).includes(a.card)),
  );
  return energyTargets(
    graph.map((row) => row.filter((i) => !used[i])),
    mode,
  );
}
function filterDescription(n: DeckEnergy) {
  if (n.remainderDestination === "deck_shuffle") return "attach_top_energy_shuffle";
  if (n.lookTop) return "attach_top_energy";
  if (n.distinctAttributes) return "attach_distinct_energy";
  if (n.specialOnly) return "attach_special_energy";
  if (n.anyEnergy) return "attach_any_energy";
  return "attach_deck_energy";
}
function energyCandidates(
  { s, seat, generation }: EffectPromptContext,
  n: EnergyNode,
  pool: CardInstanceId[],
) {
  const p = s.players[seat];
  const zone = n.kind === "attach_deck_energy" ? "deck" : n.zone;
  const hand = zone === "hand" ? handRefs(s, seat) : [];
  return pool.map((id, i) => ({
    searchRef:
      zone === "deck"
        ? [zone, seat, generation, p.deckEpoch, i].join("-")
        : zone === "hand"
          ? hand[i]!
          : [zone, seat, generation, i].join("-"),
    print: s.instances[id]!.printId,
    ...(n.kind === "attach_deck_energy" &&
    n.distinctAttributes &&
    energyAttribute(definition(s, id), n) !== undefined
      ? { bucket: "energy_" + energyAttribute(definition(s, id), n) }
      : {}),
  }));
}

function iterationBounds(
  s: Position,
  f: ResolutionFrame,
  n: NodeOf<"attach_effect_energy">,
  pool: CardInstanceId[],
  refs: string[],
  options: string[],
  max: number,
) {
  const later = refs.filter((_, i) =>
    energyGraph(s, f, n, [pool[i]!], f.remainingIterationTargets![0]!).some((row) => row.length),
  );
  const slots = Array.from({ length: n.max }, (_, i) => i);
  const best = allocationLimit(
    refs.map((ref) => [
      ...(options.includes(ref) ? slots : []),
      ...(later.includes(ref) ? slots.map((i) => i + n.max) : []),
    ]),
    "distinct",
    refs,
  );
  const needExclusive = Math.max(0, best - later.length);
  return {
    min: Math.max(0, best - Math.min(n.max, later.length)),
    max: Math.min(max, best),
    ...(needExclusive
      ? {
          requiredCardGroup: {
            options: options.filter((ref) => !later.includes(ref)),
            min: needExclusive,
          },
        }
      : {}),
  };
}
function selectionBounds(
  ctx: EffectPromptContext,
  n: EnergyNode,
  pool: CardInstanceId[],
  refs: string[],
  options: string[],
  cap: number,
) {
  const { s, frame: f } = ctx;
  const max = Math.min(n.max, cap);
  if (n.kind === "attach_deck_energy") return { min: 0, max, allowZero: true };
  const bounds =
    n.target === "iteration" && f.remainingIterationTargets?.length
      ? iterationBounds(s, f, n, pool, refs, options, max)
      : { min: Math.min(max, n.min ?? (n.optional ? 0 : max)), max };
  const target =
    n.target === "iteration"
      ? effectEnergyHosts(s, f.controller, n, f.sourceCards[0], f.iterationTarget)[0]
      : undefined;
  return {
    ...bounds,
    ...(target !== undefined ? { targetBench: target - 1 } : {}),
    ...(bounds.min === 0
      ? { allowZero: true }
      : bounds.min === bounds.max
        ? { exact: bounds.max }
        : {}),
  };
}
export function promptEnergy(ctx: EffectPromptContext, n: EnergyNode): PlayerPrompt | null {
  const { s, seat, frame: f, generation, base } = ctx;
  if (f.stepState?.kind === n.kind) {
    const prompt = targetPrompt(s, seat, generation, seat, "attach_energy");
    const slots = targetSlots(s, f, n);
    return { ...prompt, options: prompt.options.filter((_, i) => slots.includes(i)) };
  }
  if (n.kind === "attach_deck_energy" && n.revealTop) return null;
  const zone = n.kind === "attach_deck_energy" ? "deck" : n.zone;
  const pool = s.players[seat][zone].slice(
    0,
    n.kind === "attach_deck_energy" ? n.lookTop : undefined,
  );
  const graph = energyGraph(s, f, n, pool);
  const candidates = energyCandidates(ctx, n, pool);
  const refs = candidates.map((c) => c.searchRef),
    options = refs.filter((_, i) => graph[i]!.length);
  if (n.kind === "attach_effect_energy" && !options.length) return null;
  const mode = allocationMode(n);
  const cap = allocationLimit(
    graph,
    mode,
    candidates.map((c) => c.bucket ?? c.searchRef),
  );
  return cardPrompt(
    base,
    zone,
    n.kind === "attach_deck_energy" ? filterDescription(n) : n.kind,
    options,
    selectionBounds(ctx, n, pool, refs, options, cap),
    {
      ...(mode ? { energyAllocation: energyAllocation(mode, refs, graph) } : {}),
      uniqueEntities: true,
      candidates,
    },
  );
}

function completeDeckEnergy(
  { tx, result }: EffectExecContext,
  n: DeckEnergy,
  selected: CardInstanceId[],
) {
  if (n.remainderDestination === "deck_shuffle") {
    zonesOps.shuffleDeck(tx);
    flowOps.complete(
      tx,
      result(selected.length, { selectedCards: selected, executed: true, visibleChange: true }),
    );
    return;
  }
  const drawn = n.lookTop ? zonesOps.takeRemainingTop(tx, n.lookTop - selected.length) : 0;
  flowOps.complete(
    tx,
    result(selected.length + drawn, selected.length ? { selectedCards: selected } : {}),
  );
}

// The reveal happens before generating an attachment prompt; its card identity is public,
// unlike a hidden search. If no legal host remains, return the revealed card to the hand.
function revealTop(ctx: EffectExecContext, n: DeckEnergy) {
  const { s, tx, seat, frame: f, result } = ctx;
  const p = s.players[seat];
  const card = p.deck[0];
  if (!card) {
    flowOps.complete(tx, result(0));
    return;
  }
  zonesOps.reveal(tx, [card]);
  if (energyGraph(s, f, n, [card])[0]!.length) {
    attachmentOps.prepareEnergy(tx, [card], "attach_deck_energy");
  } else {
    flowOps.complete(tx, result(zonesOps.takeRemainingTop(tx, 1), { selectedCards: [card] }));
  }
}
function executeDeckEnergy(ctx: EffectExecContext, n: DeckEnergy) {
  const { tx, s, seat, frame: f, prompt, answer: d } = ctx;
  if (!d && n.revealTop) return revealTop(ctx, n);
  if (d?.kind === "select_cards") {
    const p = s.players[seat];
    const ids = selectedCards(s, seat, prompt!, d);
    if (!ids.length) return completeDeckEnergy(ctx, n, []);
    attachmentOps.prepareEnergy(tx, ids, "attach_deck_energy");
    if (n.toSource) {
      const host = board(p).findIndex((e) => isSourceHost(e, f.sourceCards[0]));
      if (host < 0) throw Error("invalid energy source");
      attachmentOps.attachNextEnergy(tx, host, true);
      completeDeckEnergy(ctx, n, ids);
    }
  } else if (d?.kind === "select_target") {
    const attached = attachmentOps.attachNextEnergy(
      tx,
      Number(d.target.split("-").at(-1)),
      n.sameHost,
    );
    if (attached) completeDeckEnergy(ctx, n, attached);
  } else throw Error("energy selection required");
}
function validDeckPlan(
  s: Position,
  f: ResolutionFrame,
  n: DeckEnergy,
  cards: CardInstanceId[],
  next: number,
) {
  const p = s.players[f.controller];
  return (
    !n.toSource &&
    (!n.revealTop || (cards.length === 1 && cards[0] === p.deck[0])) &&
    (!n.distinctTargets ||
      board(p).filter((host) => host.attachments.some((a) => cards.slice(0, next).includes(a.card)))
        .length === next) &&
    (!n.distinctAttributes ||
      new Set(cards.map((id) => energyAttribute(definition(s, id), n))).size === cards.length)
  );
}
export function validateEnergyPlan(s: Position, f: ResolutionFrame, n: EnergyNode) {
  const plan = f.stepState;
  if (
    (plan?.kind !== "attach_deck_energy" && plan?.kind !== "attach_effect_energy") ||
    plan.kind !== n.kind
  )
    return false;
  const { cards, next } = plan;
  if (
    !Number.isSafeInteger(next) ||
    next < 0 ||
    next >= cards.length ||
    cards.length > n.max ||
    new Set(cards).size !== cards.length ||
    (n.sameHost && next !== 0)
  )
    return false;
  if (
    n.kind === "attach_deck_energy"
      ? !validDeckPlan(s, f, n, cards, next)
      : n.target === "source" || n.target === "iteration"
  )
    return false;
  const p = s.players[f.controller],
    hosts = board(p);
  const pool =
    n.kind === "attach_deck_energy"
      ? p.deck.slice(0, n.lookTop === undefined ? undefined : n.lookTop - next)
      : p[n.zone];
  const graph = energyGraph(s, f, n, cards);
  return (
    targetSlots(s, f, n).length > 0 &&
    cards.every((id, i) =>
      i >= next
        ? pool.includes(id) && graph[i]!.length > 0
        : graph[i]!.some((slot) => hosts[slot]!.attachments.some((a) => a.card === id)),
    )
  );
}
export function energyPromptMeta(
  s: Position,
  frame: ResolutionFrame,
  prompt: PlayerPrompt,
  seat: SeatId,
  n: NodeOf<"attach_deck_energy" | "attach_effect_energy">,
): EffectPromptMeta | void {
  const plan = frame.stepState;
  if (
    prompt.kind === "select_target" &&
    prompt.reason === "attach_energy" &&
    seat === frame.controller &&
    (plan?.kind === "attach_deck_energy" || plan?.kind === "attach_effect_energy") &&
    plan.kind === n.kind &&
    (!n.sameHost || plan.cards.length === 1)
  )
    return { kind: "energy", energyPrint: s.instances[plan.cards[plan.next]!]!.printId };
}
export const deckEnergyHandler = defineHandler("attach_deck_energy", {
  prompt: promptEnergy,
  execute: executeDeckEnergy,
  validateStepState: validateEnergyPlan,
  projectPromptMeta: energyPromptMeta,
});
