import { canAttachEnergy } from "../../modifiers/index.js";
import type { CardInstanceId } from "../../domain/identity.js";
import type { InPlayEntityRecord, MatchState, PlayerPrompt } from "../../state/model.js";
import type { ResolutionFrame } from "../../resolution/frame.js";
import { matchesDeckEnergyHost } from "../../choices/deck-energy.js";
import { energyAttribute } from "../../choices/filters.js";
import { board, definition, isSourceHost, top } from "../../state/queries.js";
import {
  defineHandler,
  type EffectExecContext,
  type EffectPromptContext,
  type NodeOf,
} from "./types.js";
import { targetPrompt } from "../../choices/target.js";

type DeckEnergy = NodeOf<"attach_deck_energy">;

function hostMatches(s: MatchState, f: ResolutionFrame, n: DeckEnergy, host: InPlayEntityRecord) {
  return (
    (!f.iterationTarget || host.id === f.iterationTarget) &&
    (!n.toSource || isSourceHost(host, f.sourceCards[0])) &&
    (!n.namePrefix || definition(s, top(host)).name.startsWith(n.namePrefix)) &&
    matchesDeckEnergyHost(s, f.controller, n, host)
  );
}
function accepts(
  s: MatchState,
  f: ResolutionFrame,
  n: DeckEnergy,
  host: InPlayEntityRecord,
  card: CardInstanceId,
) {
  return hostMatches(s, f, n, host) && canAttachEnergy(s, host, definition(s, card), "deck");
}

function plannedTargets({ s, frame: f, seat, generation }: EffectPromptContext, n: DeckEnergy) {
  const plan = f.stepState;
  if (plan?.kind !== "attach_deck_energy") return null;
  const hosts = board(s.players[seat]);
  const prompt = targetPrompt(s, seat, generation, seat, "attach_energy");
  const { cards, next } = plan;
  prompt.options = prompt.options.filter(
    (_, i) =>
      (n.sameHost ? cards.slice(next) : [cards[next]!]).every((card) =>
        accepts(s, f, n, hosts[i]!, card),
      ) &&
      (!n.distinctTargets ||
        !hosts[i]!.attachments.some((a) => cards.slice(0, next).includes(a.card))),
  );
  return prompt;
}
function filterDescription(n: DeckEnergy) {
  if (n.remainderDestination === "deck_shuffle") return "attach_top_energy_shuffle";
  if (n.lookTop) return "attach_top_energy";
  if (n.distinctAttributes) return "attach_distinct_energy";
  if (n.specialOnly) return "attach_special_energy";
  if (n.anyEnergy) return "attach_any_energy";
  return "attach_deck_energy";
}
function promptDeck(
  { s, seat, frame: f, generation, base }: EffectPromptContext,
  n: DeckEnergy,
): PlayerPrompt {
  const p = s.players[seat];
  const hosts = board(p);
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
    attributes[i] !== undefined && hosts.some((host) => accepts(s, f, n, host, pool[i]!))
      ? [searchRef]
      : [],
  );
  return {
    ...base,
    kind: "select_cards" as const,
    zone: "deck" as const,
    filterDesc: filterDescription(n),
    max: Math.min(
      n.max,
      options.length,
      n.distinctAttributes ? new Set(attributes.filter(Boolean)).size : n.max,
      n.distinctTargets ? hosts.filter((host) => hostMatches(s, f, n, host)).length : n.max,
    ),
    min: 0,
    allowZero: true,
    uniqueEntities: true,
    candidates,
    options,
  };
}

function completeDeckEnergy(
  { m, result }: EffectExecContext,
  n: DeckEnergy,
  selected: CardInstanceId[],
) {
  if (n.remainderDestination === "deck_shuffle") {
    m.shuffleDeck();
    m.complete(
      result(selected.length, { selectedCards: selected, executed: true, visibleChange: true }),
    );
    return;
  }
  const drawn = n.lookTop ? m.takeRemainingTop(n.lookTop - selected.length) : 0;
  m.complete(result(selected.length + drawn, selected.length ? { selectedCards: selected } : {}));
}

// The reveal happens before generating an attachment prompt; its card identity is public,
// unlike a hidden search. If no legal host remains, return the revealed card to the hand.
function revealTop(ctx: EffectExecContext, n: DeckEnergy) {
  const { s, m, seat, frame: f, result } = ctx;
  const p = s.players[seat];
  const card = p.deck[0];
  if (!card) {
    m.complete(result(0));
    return;
  }
  m.reveal([card]);
  if (
    energyAttribute(definition(s, card), n) !== undefined &&
    board(p).some((host) => accepts(s, f, n, host, card))
  ) {
    m.prepareEnergy([card], "attach_deck_energy");
  } else {
    m.complete(result(m.takeRemainingTop(1), { selectedCards: [card] }));
  }
}
function executeDeckEnergy(ctx: EffectExecContext, n: DeckEnergy) {
  const { m, s, seat, frame: f, prompt, answer: d } = ctx;
  if (!d && n.revealTop) return revealTop(ctx, n);
  if (d?.kind === "select_cards") {
    const p = s.players[seat];
    const ids = d.cards.map(
      (ref) => p.deck[prompt!.candidates!.findIndex((c) => c.searchRef === ref)]!,
    );
    if (!ids.length) return completeDeckEnergy(ctx, n, []);
    m.prepareEnergy(ids, "attach_deck_energy");
    if (n.toSource) {
      const host = board(p).findIndex((e) => isSourceHost(e, f.sourceCards[0]));
      if (host < 0) throw Error("invalid energy source");
      m.attachNextEnergy(host, true);
      completeDeckEnergy(ctx, n, ids);
    }
  } else if (d?.kind === "select_target") {
    const attached = m.attachNextEnergy(Number(d.target.split("-").at(-1)), n.sameHost);
    if (attached) completeDeckEnergy(ctx, n, attached);
  } else throw Error("energy selection required");
}
function validPlan(cards: CardInstanceId[], next: number, max: number) {
  return (
    Number.isSafeInteger(next) &&
    next >= 0 &&
    next < cards.length &&
    cards.length <= max &&
    new Set(cards).size === cards.length
  );
}
function validAssignments(
  s: MatchState,
  f: ResolutionFrame,
  n: DeckEnergy,
  plan: Extract<NonNullable<ResolutionFrame["stepState"]>, { kind: "attach_deck_energy" }>,
) {
  const { cards, next } = plan;
  const p = s.players[f.controller];
  const pool = n.lookTop ? p.deck.slice(0, n.lookTop - next) : p.deck;
  const eligibleHosts = board(p).filter((host) => hostMatches(s, f, n, host));
  const eligible = (host: InPlayEntityRecord, id: CardInstanceId) =>
    canAttachEnergy(s, host, definition(s, id), "deck");
  if (n.sameHost && !eligibleHosts.some((host) => cards.every((id) => eligible(host, id))))
    return false;
  if (n.revealTop && (cards.length !== 1 || cards[0] !== p.deck[0])) return false;
  return cards.every((id, i) => {
    if (
      i >= next
        ? !pool.includes(id) || !eligibleHosts.some((host) => eligible(host, id))
        : !eligibleHosts.some(
            (host) => eligible(host, id) && host.attachments.some((a) => a.card === id),
          )
    )
      return false;
    return energyAttribute(definition(s, id), n) !== undefined;
  });
}
function validateDeckEnergy(s: MatchState, f: ResolutionFrame, n: DeckEnergy) {
  const plan = f.stepState;
  if (plan?.kind !== "attach_deck_energy") return false;
  const { cards, next } = plan;
  return (
    !n.toSource &&
    validPlan(cards, next, n.max) &&
    (!n.sameHost || next === 0) &&
    (!n.distinctTargets ||
      board(s.players[f.controller]).filter((host) =>
        host.attachments.some((a) => cards.slice(0, next).includes(a.card)),
      ).length === next) &&
    (!n.distinctAttributes ||
      new Set(cards.map((id) => energyAttribute(definition(s, id), n))).size === cards.length) &&
    validAssignments(s, f, n, plan)
  );
}
export const deckEnergyHandler = defineHandler("attach_deck_energy", {
  prompt(ctx, n) {
    if (ctx.frame.stepState?.kind === "attach_deck_energy") return plannedTargets(ctx, n);
    if (n.revealTop) return null;
    return promptDeck(ctx, n);
  },
  execute: executeDeckEnergy,
  validateStepState: validateDeckEnergy,
  projectPromptMeta(s, frame, prompt, seat, n) {
    const plan = frame.stepState;
    if (
      prompt.kind === "select_target" &&
      prompt.reason === "attach_energy" &&
      seat === frame.controller &&
      plan?.kind === n.kind &&
      (!n.sameHost || plan.cards.length === 1)
    )
      return { kind: "energy", energyPrint: s.instances[plan.cards[plan.next]!]!.printId };
  },
});
