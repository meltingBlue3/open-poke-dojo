import { actionName, actionSourceSlots } from "../../../components/battle/battleTypes";
import { isCheckup } from "./counters";
import { CONTACT_MS } from "./combat";
import type { Flight, Motion } from "./motion";
import {
  damageOf,
  type Entry,
  type Live,
  type Location,
  type Side,
  type Transition,
} from "./transition";

function attachedCards(entity: Live) {
  let offset = 0;
  return entity.attachments.map((print, index) => {
    const role = entity.roles[index];
    const units = entity.attachmentEnergyUnits[index] ?? 0;
    const code = units ? entity.energyUnits[offset]?.[0] : undefined;
    offset += units;
    return { role, print, code };
  });
}

function attachments(side: Side, { at, entity, from }: Entry, motion: Motion) {
  const { owner, before, after } = side;
  const old = from ? attachedCards(from.entity) : [];
  let delay = 0;
  for (const { print, role, code } of attachedCards(entity)) {
    const existing = old.findIndex((card) => card.print === print && card.role === role);
    if (existing >= 0) {
      old.splice(existing, 1);
      continue;
    }
    if (role !== "pokemon_tool" && role !== "basic_energy" && role !== "special_energy") continue;
    const kind = role === "pokemon_tool" ? "tool" : "energy";
    const discarded =
      before.discard.filter((v) => v === print).length >
      after.discard.filter((v) => v === print).length;
    const source = discarded
      ? "discard"
      : before.deck > after.deck && before.handCount <= after.handCount
        ? "deck"
        : "hand";
    motion.flights.push({ kind, print, code, owner, from: `${owner}:${source}`, to: at, delay });
    if (!motion.pulses.some((p) => p.kind === kind && p.at === at)) {
      motion.pulses.push({ kind, at, delay: 300 });
    }
    delay = Math.min(delay + 50, 350);
  }
  // Existing attachments can supply additional units without changing zones.
  if (
    from &&
    entity.energyUnits.length > from.entity.energyUnits.length &&
    !motion.pulses.some((p) => p.kind === "energy" && p.at === at)
  ) {
    motion.pulses.push({ kind: "energy", at });
  }
}

function ability(tx: Transition, side: Side, { at, entity, from, slot }: Entry, motion: Motion) {
  const used = entity.usedAbilityNames?.find(
    (name) => !from?.entity.usedAbilityNames?.includes(name),
  );
  const action = side.owner === "self" ? tx.command : undefined;
  let text = used;
  if (!text && action?.kind === "card_action" && actionSourceSlots([action]).includes(slot)) {
    text = actionName(tx.catalog, entity.print, action.scriptId);
  }
  if (!text && action?.kind === "ability" && action.target === slot) {
    text =
      tx.catalog[entity.print]?.abilitiesSummary.find((a) => a.id === action.slot)?.name ??
      "特性发动";
  }
  if (text) motion.pulses.push({ kind: "ability", at, text });
}

function status(tx: Transition, { at, from, entity }: Entry, motion: Motion) {
  const old = from?.entity;
  const applied = entity.statuses.some((value) => !old?.statuses.includes(value));
  const tick = from && isCheckup(tx, from) && damageOf(entity) > damageOf(from.entity);
  const badge = motion.floats[at];
  const hasDirectHit = Array.from(tx.damageTargets.values()).some(
    (target) => !target.departing && target.at === at,
  );
  if (tick && badge && !hasDirectHit) badge.shake = false;
  if (applied || tick) motion.pulses.push({ kind: "status", at });
}

function knockedOut(tx: Transition, side: Side, removed: Location, motion: Motion) {
  const { owner, before, after } = side;
  const { at, entity } = removed;
  const print = entity.print;
  const lost = after.lostZone.slice(before.lostZone.length).includes(print);
  const discarded = after.discard.slice(before.discard.length).includes(print);
  const impact = motion.departingFloats[at];
  const prizeTaken = tx.sides.some(
    (other) =>
      other !== side && other.before.prizes.some((has, i) => has && !other.after.prizes[i]),
  );
  if (!(impact || prizeTaken || discarded || lost)) return;
  if (tx.previous.prompt?.kind === "overflow" || tx.command?.kind === "discard_self") return;
  if (
    !impact &&
    tx.events.some((e) => e.type === "returned" && e.seat === side.seat && e.print === print)
  )
    return;
  const flight: Flight = {
    kind: "knockout",
    previous: true,
    owner,
    from: at,
    to: `${owner}:${lost ? "lost" : "discard"}`,
    print,
  };
  if (impact) {
    flight.impact = impact;
    if (impact.delay && impact.delay > CONTACT_MS) flight.delay = impact.delay - CONTACT_MS;
  }
  motion.flights.push(flight);
}

export function fieldMotion(tx: Transition, motion: Motion) {
  for (const side of tx.sides) {
    for (const entry of side.field) {
      const { at, from, entity } = entry;
      if (!from) motion.pulses.push({ kind: "enter", at });
      else if (from.at !== at) motion.moves.push({ from: from.at, to: at });
      else if (
        entity.forms.length > from.entity.forms.length ||
        entity.print !== from.entity.print
      ) {
        motion.pulses.push({ kind: "evolve", at });
      }
      attachments(side, entry, motion);
      ability(tx, side, entry, motion);
      status(tx, entry, motion);
    }
    for (const removed of side.removed) knockedOut(tx, side, removed, motion);
  }
}
