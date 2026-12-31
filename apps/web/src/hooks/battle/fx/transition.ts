import type { Action, Decision, SeatId } from "@open-poke-dojo/engine";
import type {
  BattleViewEnvelope,
  ProjectedEntity,
  ProjectedEvent,
  ProjectedPlayer,
} from "@open-poke-dojo/protocol";
import type { BattleCatalog } from "../../../utils/battleHud";
import { resolvePromptTarget } from "../../../components/battle/logic/promptTargets";
import type { SlotHpSnapshot } from "./feedback";

export type Owner = "self" | "opp";
export type Slot = `${Owner}:${number}`;
export type Anchor =
  | Slot
  | "stadium"
  | "center"
  | `${Owner}:${"deck" | "hand" | "discard" | "lost" | "field" | `prize${number}` | `hand${number}`}`;
export type Live = Exclude<ProjectedEntity, { faceDown: true }>;
export type Location = { at: Slot; slot: number; entity: Live };
export type Entry = Location & { from: Location | undefined };
export type Side = {
  owner: Owner;
  seat: SeatId;
  before: ProjectedPlayer;
  after: ProjectedPlayer;
  field: Entry[];
  removed: Location[];
  selected: number[];
};

export type DamageTarget = { at: Slot; departing: boolean };

export interface Transition {
  previous: BattleViewEnvelope;
  envelope: BattleViewEnvelope;
  seat: SeatId;
  catalog: BattleCatalog;
  events: ProjectedEvent[];
  damageTargets: Map<ProjectedEvent, DamageTarget>;
  sides: Side[];
  command: Action | Decision | undefined;
  sameSeat: boolean;
  seqKey: string;
}

export function relative(seat: SeatId, observer: SeatId): Owner {
  return seat === observer ? "self" : "opp";
}

export function visibleEvents(envelope: BattleViewEnvelope) {
  // Inspections are private and vary in number across solo-mirror perspectives.
  return envelope.recentEvents.filter((event) => event.type !== "cardsInspected");
}

function positions(player: ProjectedPlayer, owner: Owner): Location[] {
  const field: Location[] = [];
  [player.active, ...player.bench].forEach((entity, slot) => {
    if (entity && !("faceDown" in entity)) field.push({ at: `${owner}:${slot}`, slot, entity });
  });
  return field;
}

export function damageOf(entity: Live) {
  return Math.max(0, entity.maxHp - entity.hp);
}

function sameStrings(a: readonly string[], b: readonly string[]) {
  return a.length === b.length && a.every((value, i) => value === b[i]);
}

function sameForms(a: readonly (readonly string[])[], b: readonly (readonly string[])[]) {
  return a.length === b.length && a.every((layer, i) => sameStrings(layer, b[i]!));
}

function sameForm(a: Live, b: Live) {
  return a.print === b.print && sameForms(a.forms, b.forms);
}

type Movement = {
  moving: boolean;
  shrinking: boolean;
  chosen?: number | undefined;
  hits: Map<number, number>;
};

function selectedPair(from: number, to: number, selected?: number) {
  return selected && ((from === selected && to === 0) || (to === selected && from === 0));
}

function matchWeight(old: Location, current: Location, movement: Movement) {
  const { moving, shrinking, chosen, hits } = movement;
  const sameSlot = old.slot === current.slot;
  const a = old.entity;
  const b = current.entity;
  if (!sameForm(a, b)) {
    // A change in form at the same position preserves the underlying in-play entity.
    return sameSlot && a.forms[0]?.[0] && a.forms[0][0] === b.forms[0]?.[0] ? 1 : 0;
  }
  if (selectedPair(old.slot, current.slot, chosen)) return 100;
  const hit = hits.get(old.slot) ?? 0;
  if (shrinking && hit > 0 && hit >= a.hp) return 0;
  let score = 2;
  if (sameSlot) score += moving ? 1 : 10;
  if (damageOf(a) + hit === damageOf(b)) score += hit ? 8 : 3;
  if (sameStrings(a.attachments, b.attachments)) score += 4;
  return score;
}

type Hit = Extract<ProjectedEvent, { type: "damage" }>;

function slotOf(hit: Hit) {
  return hit.target === "active" ? 0 : hit.bench + 1;
}

function movementFor(
  before: ProjectedPlayer,
  after: ProjectedPlayer,
  events: ProjectedEvent[],
  command: Transition["command"],
  selected: number[],
): Movement {
  const hits = new Map<number, number>();
  let switched = false;
  for (const ev of events) {
    if (ev.type === "switched") switched = true;
    if (ev.type !== "damage" || switched) continue;
    const slot = slotOf(ev);
    hits.set(slot, (hits.get(slot) ?? 0) + ev.D6);
  }
  const retreated = !before.retreated && after.retreated;
  const promoted = !before.active && !!after.active;
  const shrinking =
    after.bench.length + Number(!!after.active) < before.bench.length + Number(!!before.active);
  let chosen: number | undefined;
  if (retreated && command?.kind === "retreat") chosen = command.bench + 1;
  if (promoted && command?.kind === "promote") chosen = command.bench + 1;
  if (switched && selected.length === 1) chosen = selected[0];
  return { hits, chosen, shrinking, moving: switched || retreated || promoted || shrinking };
}

function compareSide(
  before: ProjectedPlayer,
  after: ProjectedPlayer,
  seat: SeatId,
  owner: Owner,
  movement: Movement,
  selected: number[],
): Side {
  const removed = positions(before, owner);
  const field: Entry[] = positions(after, owner).map((item) => ({ ...item, from: undefined }));
  // Reserve the strongest public matches first, including undisturbed copies on a compacting bench.
  const candidates = field.flatMap((item) =>
    removed.map((from) => ({
      item,
      from,
      weight: matchWeight(from, item, movement),
    })),
  );
  for (const { item, from, weight } of candidates.sort((a, b) => b.weight - a.weight)) {
    if (!weight || item.from) continue;
    const index = removed.indexOf(from);
    if (index < 0) continue;
    item.from = from;
    removed.splice(index, 1);
  }
  return { seat, owner, before, after, field, removed, selected };
}

// Resolve prompt references while still in the submitting observer's view.
// Only public field positions are carried over when the perspective changes.
function selectedSlots(
  previous: BattleViewEnvelope,
  catalog: BattleCatalog,
  command: Transition["command"],
) {
  const { prompt, observerRole } = previous;
  const slots: Record<SeatId, number[]> = { A: [], B: [] };
  if (observerRole.role !== "player" || !prompt) return slots;
  const seat = observerRole.seat;
  const refs =
    command?.kind === "select_target"
      ? [command.target]
      : command?.kind === "allocate_counters"
        ? prompt.options.filter((_, i) => command.allocations[i])
        : prompt.kind === "select_target" && prompt.options.length === 1
          ? prompt.options
          : [];
  for (const ref of refs) {
    const target = resolvePromptTarget(
      catalog,
      String(ref),
      seat,
      previous,
      prompt.kind === "allocate_counters",
    );
    if (!target) continue;
    const side = target.owner === "self" ? seat : seat === "A" ? "B" : "A";
    slots[side].push(target.slot);
  }
  return slots;
}

// An event's slot is relative to the instant of the hit. Rebind it to the
// surviving card or its outgoing visual before the bench compacts.
function resolveDamageTargets(sides: Side[], events: ProjectedEvent[]) {
  const targets = new Map<ProjectedEvent, DamageTarget>();
  const switched = new Set<SeatId>();
  for (const ev of events) {
    if (ev.type === "switched") switched.add(ev.seat);
    if (ev.type !== "damage") continue;
    const side = sides.find((s) => s.seat === ev.seat)!;
    const slot = slotOf(ev);
    const afterSwap = switched.has(ev.seat);
    const entry = side.field.find((x) => (afterSwap ? x.slot : x.from?.slot) === slot);
    if (entry) {
      targets.set(ev, { at: entry.at, departing: false });
      continue;
    }
    const removed =
      afterSwap && side.removed.length === 1
        ? side.removed[0]
        : side.removed.find((x) => x.slot === slot);
    targets.set(
      ev,
      removed
        ? { at: removed.at, departing: true }
        : { at: `${side.owner}:${slot}`, departing: false },
    );
  }
  return targets;
}

export function transition(
  previous: BattleViewEnvelope,
  envelope: BattleViewEnvelope,
  seat: SeatId,
  catalog: BattleCatalog,
  command?: Action | Decision,
): Transition {
  const prior = previous.observerRole;
  const sameSeat = prior.role !== "player" || prior.seat === seat;
  const events = visibleEvents(envelope).slice(visibleEvents(previous).length);
  const selected = selectedSlots(previous, catalog, command);
  const sides = (["A", "B"] as const).map((s) => {
    const before = previous.view.players[s];
    const after = envelope.view.players[s];
    const movement = movementFor(
      before,
      after,
      events.filter((ev) => ev.seat === s),
      prior.role === "player" && s === prior.seat ? command : undefined,
      selected[s],
    );
    return compareSide(before, after, s, relative(s, seat), movement, selected[s]);
  });
  const damageTargets = resolveDamageTargets(sides, events);
  return {
    previous,
    envelope,
    seat,
    catalog,
    events,
    damageTargets,
    sides,
    sameSeat,
    command: sameSeat ? command : undefined,
    seqKey: `${seat}-${envelope.observerVersion}-${envelope.recentEvents.length}`,
  };
}

export function damageMaps(sides: Side[]) {
  const prevDamageMap = new Map<string, SlotHpSnapshot>();
  const nextDamageMap = new Map<string, SlotHpSnapshot>();
  for (const { field } of sides) {
    for (const { at, entity, from } of field) {
      if (!from) continue;
      prevDamageMap.set(at, { print: entity.print, damage: damageOf(from.entity) });
      nextDamageMap.set(at, { print: entity.print, damage: damageOf(entity) });
    }
  }
  return { prevDamageMap, nextDamageMap };
}
