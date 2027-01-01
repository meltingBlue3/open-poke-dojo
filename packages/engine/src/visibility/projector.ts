import { actionLocked } from "../behaviors/active.js";
import { turnEndOrder, turnEndSource } from "../damage/responses.js";
import { other, type ProjectedRole, type SeatId } from "../domain/content.js";
import type { Position, InPlayEntityRecord, PlayerPrompt, StepJournal } from "../state/model.js";
import { clone } from "../state/model.js";
import * as query from "../state/queries.js";
import * as modifiers from "../modifiers/index.js";
import { projectEffectPromptMeta } from "../effects/handlers/registry.js";
import { legalActions } from "../legality/queries.js";
import type { EffectPromptMeta } from "../effects/handlers/types.js";
import type { ResolutionFrame as Frame, EffectNode } from "../resolution/frame.js";

// Wire-level presentation fields. The internal effect discriminant is never projected.
type PromptMeta = {
  sourcePrint?: string;
  orderSources?: { print: string; slot: number; abilityIndex: number | null }[];
  targetSeat?: SeatId;
  prizeAction?: "reveal" | "discard" | "swap_deck_top";
  reason?: string;
  energyPrint?: string;
  transferFrom?: number;
  transferTo?: number;
};

function applyEffectMeta(meta: PromptMeta, effect?: EffectPromptMeta) {
  if (effect?.kind === "prize") meta.prizeAction = effect.prizeAction;
  if (effect?.kind === "reason") meta.reason = effect.reason;
  if (effect?.kind === "energy") meta.energyPrint = effect.energyPrint;
  if (effect?.kind === "transfer") {
    if (effect.transferFrom !== undefined) meta.transferFrom = effect.transferFrom;
    if (effect.transferTo !== undefined) meta.transferTo = effect.transferTo;
  }
}

type Print = (id: string) => string;
function usedAbilityNames(s: Position, e: InPlayEntityRecord) {
  const used = s.players[s.current].entityAbilityUsed;
  if (!used.length) return [];
  const grants = e.attachments.flatMap(({ role, card }) =>
    role === "pokemon_tool" ? (query.definition(s, card).grant ?? []) : [],
  );
  return [...query.pokemon(s, e).abilities, ...grants]
    .filter((a) => a.quota && a.quota !== "unlimited" && used.includes(e.id + "/" + a.id))
    .map((a) => a.name);
}

type FaceUpEntity = ReturnType<typeof projectFaceUpEntity>;
type FaceDownEntity = { faceDown: true } & { [K in keyof FaceUpEntity]?: never };
type EntityView = FaceDownEntity | (FaceUpEntity & { faceDown?: never });

const projectEntity = (s: Position, e: InPlayEntityRecord, print: Print): EntityView =>
  s.turn ? projectFaceUpEntity(s, e, print) : { faceDown: true };

function projectFaceUpEntity(s: Position, e: InPlayEntityRecord, print: Print) {
  const statuses: ("sleep" | "paralysis" | "confusion" | "poison" | "burn")[] = [];
  if (e.conditions.poison) statuses.push("poison");
  if (e.conditions.burn) statuses.push("burn");
  if (e.conditions.exclusive) statuses.push(e.conditions.exclusive.kind);
  const mon = query.pokemon(s, e);
  const used = usedAbilityNames(s, e);
  const lock = modifiers.queryAttackRestrictions(s, e);
  const effWeakness = modifiers.queryEffectiveWeakness(s, e);
  const weaknessOverride =
    effWeakness &&
    (effWeakness.attribute !== mon.weakness?.attribute ||
      effWeakness.factor !== mon.weakness?.factor)
      ? effWeakness
      : null;
  return {
    print: print(query.top(e)),
    ...(used.length ? { usedAbilityNames: used } : {}),
    hp: Math.max(0, query.remainingHP(s, e)),
    maxHp: Math.max(0, query.effectiveMaxHP(s, e)),
    retreatCost: query.retreatCost(s, e),
    energyUnits: query.energyUnits(s, e),
    attachmentEnergyUnits: e.attachments.map((a) => modifiers.attachmentUnits(s, e, a).length),
    statuses,
    conditions: {
      poison: e.conditions.poison?.counters ?? null,
      burn: e.conditions.burn?.counters ?? null,
      exclusive: e.conditions.exclusive?.kind ?? null,
    },
    cannotAttack: lock.cannotAttack,
    cannotRetreat: Boolean(mon.cannotRetreat || lock.cannotRetreat),
    weaknessOverride,
    weaknessRemoved: Boolean(mon.weakness && !effWeakness),
    roles: e.attachments.map((a) => a.role),
    forms: e.layers.map((l) => l.cards.map(print)),
    attachments: e.attachments.map((x) => print(x.card)),
  };
}

type Hidden = Position["progress"]["concealed"];
function projectPlayer(s: Position, a: SeatId, seat: SeatId | null, hidden: Hidden, print: Print) {
  const p = s.players[a];
  const toolLocked = s.turn > 0 && actionLocked(s, a, "tool");
  const itemLocked =
    toolLocked ||
    (s.turn > 0 && modifiers.values(s, a, "cannot_play_item", p.active ?? undefined).length > 0);
  return {
    deck: p.deck.length,
    handCount: hidden?.seat === a ? hidden.handCount : p.hand.length,
    hand:
      seat === a ? p.hand.map((id, i) => ({ ref: query.ref(s, a, i), print: print(id) })) : null,
    active: p.active ? projectEntity(s, p.active, print) : null,
    bench: p.bench.map((e) => projectEntity(s, e, print)),
    prizes: p.prizes.map((x) => !!x.card || (hidden?.seat === a && hidden.slots.includes(x.slot))),
    faceUpPrizes: p.prizes.map((x) => {
      const id =
        x.faceUp && x.card
          ? x.card
          : hidden?.seat === a
            ? hidden.faceUp?.find((v) => v.slot === x.slot)?.card
            : null;
      return id ? print(id) : null;
    }),
    discard: p.discard.map(print),
    lostZone: p.lostZone.map(print),
    attached: p.attached,
    retreated: p.retreated,
    supporterUsed: p.supporterUsed,
    vstarUsed: p.vstarUsed,
    gxUsed: p.gxUsed,
    stadiumPlayed: p.stadiumPlayed,
    stadiumUsed: Boolean(p.stadiumUsed),
    locks: { items: itemLocked, tools: toolLocked },
    personalTurns: p.personalTurns,
  };
}

function visiblePrompt(s: Position, seat: SeatId | null) {
  const group = s.next.type === "decision" ? s.next.group : null;
  if (!seat || !group || group.sealed[seat]) return null;
  let prompt = group.prompts.find((p) => p.seat === seat) ?? null;
  // Destination labels are presentation only. Preserve the persisted prompt for old replays.
  const frame = s.stack.at(-1);
  const step = frame?.nodes[frame.stepIndex];
  if (prompt?.zone === "discard") {
    if (step?.kind === "recover_discard")
      prompt = { ...prompt, filterDesc: "recover_" + step.destination };
    else if (step?.kind === "bench_from_discard") prompt = { ...prompt, filterDesc: step.kind };
  } else if (prompt?.zone === "hand" && prompt.filterDesc === "any") {
    if (step?.kind === "pay_discard_cost" && !step.destination)
      prompt = { ...prompt, filterDesc: "discard_cost" };
  }
  return prompt;
}

function applyStepMeta(meta: PromptMeta, prompt: PlayerPrompt, frame: Frame, step: EffectNode) {
  if (prompt.kind === "choose_option" && !prompt.reason && step.kind === "optional")
    meta.reason = step.nodes[0]?.kind === "draw_cards" ? "optional_draw" : "optional_effect";
  if (prompt.kind !== "select_target") return;
  if (prompt.targetSeat) meta.targetSeat = prompt.targetSeat;
  else if (step.kind === "return_pokemon") meta.targetSeat = frame.controller;
  else if (step.kind === "switch_active")
    meta.targetSeat = step.side === "self" ? frame.controller : other(frame.controller);

  if (prompt.reason) meta.reason = prompt.reason;
  else if (step.kind === "return_pokemon") meta.reason = "return_pokemon";
  else if (step.kind === "switch_active")
    meta.reason = meta.targetSeat !== prompt.seat ? "switch_opponent" : "switch_self";
  else if (step.kind === "select_target" && frame.nodes.some((x) => x.kind === "place_counter"))
    meta.reason = "place_counter";
}
function promptMetadata(s: Position, prompt: PlayerPrompt | null, print: Print): PromptMeta | null {
  // Presentation-only context; never change the persisted prompt.
  const frame = s.stack.at(-1);
  if (!prompt || !frame) return null;
  const step = frame.nodes[frame.stepIndex];
  const meta: PromptMeta = {};
  const isEffectPrompt =
    prompt.kind === "select_cards" ||
    prompt.kind === "select_target" ||
    prompt.kind === "allocate_counters" ||
    prompt.kind === "choose_option" ||
    prompt.kind === "choose_order";
  const order = prompt.kind === "choose_order" && turnEndOrder(s, frame);
  if (order) {
    const hosts = query.board(s.players[frame.controller]);
    return {
      orderSources: order.map(({ card, host, ability }) => ({
        print: print(card),
        slot: hosts.indexOf(host!),
        abilityIndex: ability ? query.pokemon(s, host!).abilities.indexOf(ability) : null,
      })),
    };
  }
  if (isEffectPrompt && frame.sourceCards[0])
    meta.sourcePrint = print(turnEndSource(s, frame)?.card ?? frame.sourceCards[0]);
  if (step) applyStepMeta(meta, prompt, frame, step);
  applyEffectMeta(meta, projectEffectPromptMeta(s, frame, prompt, prompt.seat));
  return Object.keys(meta).length ? meta : null;
}

type MatchEvent = StepJournal["events"][number];
function projectCombatEvent(e: MatchEvent, print: Print) {
  const face = (id?: string) => (id ? { print: print(id) } : {});
  switch (e.type) {
    case "returned":
      return { type: e.type, seat: e.seat, print: print(e.card) };
    case "attack":
      return { type: e.type, seat: e.seat, attack: e.attack, ...face(e.card) };
    case "attackCopied":
      return { type: e.type, seat: e.seat, attack: e.attack, print: print(e.card) };
    case "coinFlipped":
      return { type: e.type, seat: e.seat, flips: e.flips, ...face(e.source) };
    case "damage": {
      const damage = { type: e.type, seat: e.seat, D6: e.trace.D6 };
      return e.bench === undefined
        ? { ...damage, target: "active" as const }
        : { ...damage, target: "bench" as const, bench: e.bench };
    }
  }
}
function projectEvent(e: MatchEvent, seat: SeatId | null, print: Print) {
  const combat = projectCombatEvent(e, print);
  if (combat !== undefined) return combat;
  switch (e.type) {
    case "cardsInspected":
      return seat === e.seat
        ? { type: "cardsInspected" as const, seat: e.seat, prints: e.cards.map(print) }
        : null;
    case "cardsRevealed":
    case "cardsDiscarded":
    case "cardsLost":
    case "trainerUsed":
      return { type: e.type, seat: e.seat, prints: e.cards.map(print) };
    case "deckShuffled":
    case "handDeckTopSwapped":
    case "trainerCheck":
    case "switched":
      return e;
    case "effectBlocked":
    case "damageCountersPlaced":
    case "damageCountersMoved":
      return { type: e.type, seat: e.seat, count: e.count };
    default:
      return null;
  }
}
function projectEvents(events: MatchEvent[], seat: SeatId | null, print: Print, eventTurn: number) {
  const eventTurns: number[] = [];
  const projectedEvents = events
    .map((e) => {
      if (e.type === "window" && e.window === "T0") {
        eventTurn = e.turn;
        return null;
      }
      const mapped = projectEvent(e, seat, print);
      if (mapped !== null) eventTurns.push(eventTurn);
      return mapped;
    })
    .filter((e) => e !== null);
  return { projectedEvents, eventTurns };
}

function viewedCards(s: Position, seat: SeatId | null, print: Print) {
  return seat === s.current &&
    s.progress.task?.kind === "borrow" &&
    s.progress.task.from === "rival_hand"
    ? s.players[other(s.current)].hand.map(print)
    : null;
}
function provisionalCoins(s: Position, seat: SeatId | null) {
  return seat === s.current && s.progress.task?.kind === "reroll"
    ? s.progress.pendingCoin?.rounds.at(-1)?.flips.map((x) => x.adopted)
    : null;
}

export function project(
  s: Position,
  o: ProjectedRole,
  events: MatchEvent[] = [],
  signs: StepJournal["signs"] = [],
  fromTurn = 0,
) {
  const seat = o.role === "player" ? o.seat : null;
  // Do not publish the private selection until disposal or a public effect.
  const hidden = s.progress.concealed?.seat !== seat ? s.progress.concealed : undefined;
  const print = (id: string) => s.instances[id]!.printId;
  const group = s.next.type === "decision" ? s.next.group : null;
  const prompt = visiblePrompt(s, seat);
  const promptMeta = promptMetadata(s, prompt, print);
  const { projectedEvents, eventTurns } = projectEvents(events, seat, print, fromTurn);
  return clone({
    stadium: s.stadium
      ? {
          print: print(s.stadium.card),
          owner: s.stadium.owner,
          toolsSuppressed: modifiers.toolsSuppressed(s),
        }
      : null,
    role: o.role,
    choiceHolder: s.choiceHolder,
    firstPlayer: s.first,
    first: s.first,
    turn: s.turn,
    current: s.turn ? s.current : null,
    window: s.window === "H" && (prompt?.kind !== "resolve" || hidden) ? "K" : s.window,
    result: s.result,
    players: {
      A: projectPlayer(s, "A", seat, hidden, print),
      B: projectPlayer(s, "B", seat, hidden, print),
    },
    prompt,
    promptMeta,
    viewing: viewedCards(s, seat, print),
    provisionalCoins: provisionalCoins(s, seat),
    signs,
    waiting: !!group && !prompt && !hidden && group.prompts[0]?.kind !== "prize",
    staging: s.staging
      .filter((x) => x.purpose === "in_use_trainer")
      .map((x) => ({ seat: x.owner, print: print(x.card) })),
    events: projectedEvents,
    eventTurns,
    actions: seat ? legalActions(s, seat) : [],
    observerVersion: s.observerVersions[o.role === "player" ? o.seat : o.role],
    mulligans: events.filter((e) => e.type === "mulligan"),
  });
}

export type ObserverView = ReturnType<typeof project>;
export type ObserverKey = keyof Position["observerVersions"];
export type CachedObserverViews = Record<ObserverKey, ObserverView>;
export const observerKeys = Object.freeze(["A", "B", "spectator", "public_replay"] as const);
export const roleFor = (key: ObserverKey): ProjectedRole =>
  key === "A" || key === "B" ? { role: "player", seat: key } : { role: key };
