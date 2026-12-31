import type { ProjectedEvent } from "@open-poke-dojo/protocol";
import { resolveAttackTitle } from "./feedback";
import type { Motion, Pulse } from "./motion";
import { relative, type Owner, type Side, type Transition } from "./transition";

type Declaration = Extract<ProjectedEvent, { type: "attack" | "attackCopied" }>;
export type AttackFx = { owner: Owner; kind: "charge" | "cast" | "lunge"; title: string };
export const CONTACT_MS = 140;

function declaration({ previous, events }: Transition) {
  const fresh = events.findLast(
    (ev): ev is Declaration => ev.type === "attack" || ev.type === "attackCopied",
  );
  if (fresh) return { event: fresh, fresh: true, settled: false };
  // A decision may settle a declaration from any number of earlier snapshots.
  if (!previous.view.window.startsWith("A")) return null;
  let settled = false;
  for (let i = previous.recentEvents.length - 1; i >= 0; --i) {
    if (previous.view.eventTurns[i] !== previous.view.turn) break;
    const event = previous.recentEvents[i]!;
    if (event.type === "attack" || event.type === "attackCopied")
      return { event, fresh: false, settled };
    if (event.type === "effectBlocked" || (event.type === "damage" && event.D6 > 0)) settled = true;
  }
  return null;
}

function attackTitle(tx: Transition, ev: Declaration) {
  const source = tx.previous.view.players[ev.seat].active;
  const print = ev.print ?? (source && "print" in source ? source.print : undefined);
  return resolveAttackTitle(tx.catalog, print, ev.attack, "招式发动");
}

export function attackFeedback(tx: Transition, motion: Motion): AttackFx | null {
  const declared = declaration(tx);
  if (!declared) return null;
  const { event, fresh, settled } = declared;
  const owner = relative(event.seat, tx.seat);
  const title = attackTitle(tx, event);
  const damage = tx.events.filter((e) => e.type === "damage" && e.D6 > 0);
  if (damage.some((ev) => ev.seat !== event.seat)) {
    for (const ev of damage) {
      const target = tx.damageTargets.get(ev);
      if (!target) continue;
      const badge = target.departing ? motion.departingFloats[target.at] : motion.floats[target.at];
      if (badge) badge.delay = CONTACT_MS;
    }
    return { owner, title, kind: "lunge" };
  }
  if (damage.length || settled || tx.events.some((ev) => ev.type === "effectBlocked")) return null;
  const { view, prompt } = tx.envelope;
  if (
    view.window.startsWith("A") ||
    (prompt && ["select_target", "allocate_counters", "select_cards"].includes(prompt.kind))
  ) {
    return fresh ? { owner, title, kind: "charge" } : null;
  }
  return { owner, title, kind: "cast" };
}

function blockFeedback(tx: Transition, side: Side, motion: Motion) {
  const count = tx.events.filter((e) => e.type === "effectBlocked" && e.seat === side.seat).length;
  if (!count) return;
  const choices = side.selected;
  const targets = side.field.filter(
    ({ at, slot, from }) =>
      !motion.floats[at] && (!choices.length || choices.includes(from?.slot ?? slot)),
  );
  // The wire event identifies a seat, not an entity. Never invent a bench index.
  if (targets.length && targets.length <= count) {
    for (const { at } of targets) motion.pulses.push({ kind: "block", at });
  } else {
    motion.pulses.push({ kind: "block", at: `${side.owner}:field` });
  }
}

export function combatMotion(tx: Transition, motion: Motion) {
  const attack = attackFeedback(tx, motion);
  if (attack && attack.kind !== "lunge") {
    const pulse: Pulse = { kind: attack.kind, at: `${attack.owner}:0` };
    if (attack.kind === "cast") pulse.text = attack.title;
    motion.pulses.push(pulse);
  }
  for (const side of tx.sides) blockFeedback(tx, side, motion);
  return attack;
}
