import type {
  CardDefinition,
  EffectNode,
  AttackSlotDefinition,
  AbilitySlotDefinition,
} from "@open-poke-dojo/engine";
import type { SlotReview, PrintReview } from "./types.js";

import { walk, finiteEffects } from "./effects.js";

interface Entry {
  kind: SlotReview["kind"];
  id?: string;
  quota?: string | undefined;
  traits: string[];
}
export function boundedDefinition(d: CardDefinition) {
  const mon = d.category === "pokemon" ? d : d.asPokemon;
  const attacks = [...(mon?.attacks ?? []), ...(d.grantedAttacks ?? [])];
  return (
    attacks.every((a) => a.cost.every((x) => Number.isSafeInteger(x) && x >= 1 && x <= 11)) &&
    finiteEffects([
      d.category === "trainer" ? d.effect : [],
      ...attacks.map((a) => a.a5Effect ?? []),
    ])
  );
}
function operations(nodes: EffectNode[]): string[] {
  return Array.from(walk(nodes), ({ effect: n }) =>
    n.kind === "borrow" ? "borrow:" + n.from : n.kind,
  );
}
function attack(a: AttackSlotDefinition, kind: SlotReview["kind"]): Entry {
  return {
    kind,
    id: a.id,
    quota: a.powerKind && "player:" + a.powerKind,
    traits: [...(a.damage ? ["damage"] : []), ...operations(a.a5Effect ?? [])],
  };
}
function ability(a: AbilitySlotDefinition, kind: SlotReview["kind"]): Entry {
  const quota = a.powerKind
    ? "player:" + a.powerKind
    : typeof a.quota === "object"
      ? "group:" + a.quota.group
      : a.quota;
  return {
    kind,
    id: a.id,
    quota,
    traits: [...(a.rule ? [a.rule] : []), ...(a.mechanic ? [a.mechanic] : [])],
  };
}
function entries(d: CardDefinition): Entry[] {
  const out: Entry[] = [];
  if (d.category === "energy") out.push({ kind: "energy", traits: [] });
  if (d.category === "trainer")
    out.push({
      kind: "trainer",
      traits: [
        d.subtype,
        ...(d.pairPlayCount ? ["pair:" + d.pairPlayCount] : []),
        ...(d.asPokemon ? ["as_pokemon"] : []),
        ...operations(d.effect),
      ],
    });
  const mon = d.category === "pokemon" ? d : d.asPokemon;
  if (mon) {
    for (const a of mon.attacks)
      out.push(
        attack(
          a,
          d.category !== "pokemon" ? "form_attack" : a.powerKind ? "power_attack" : "attack",
        ),
      );
    for (const a of mon.abilities)
      out.push(
        ability(
          a,
          d.category !== "pokemon" ? "form_ability" : a.powerKind ? "power_ability" : "ability",
        ),
      );
  }
  if (d.asAttachment) out.push({ kind: "attachment", traits: [d.asAttachment] });
  if (d.grant) out.push(ability(d.grant, "grant_ability"));
  for (const a of d.grantedAttacks ?? []) out.push(attack(a, "grant_attack"));
  return out;
}

/** The inventory comes from the review. Walk the actual entries separately:
 * equal counts cannot excuse a lost ability or a substituted attack. */
export function unsupported(d: CardDefinition, r: PrintReview) {
  const bad = new Set<string>();
  const required = new Set(r.required);
  const found = new Set<string>();
  const slots = new Set<string>();
  const actual = entries(d);
  const mon = d.category === "pokemon" ? d : d.asPokemon;
  // The current proof format carries one quota per source. Both can be
  // checked by the engine, so never discard a second obligation here.
  for (const a of [...(mon?.abilities ?? []), ...(d.grant ? [d.grant] : [])])
    if ((a.powerKind && a.quota) || (typeof a.quota === "object" && !a.quota.group)) bad.add(a.id);
  if (mon && !mon.attacks.length && !mon.abilities.length) bad.add("host_without_entry");
  if (!required.size || required.size !== r.required.length) bad.add("source");
  for (const s of r.slots) {
    if (
      !s.source.startsWith(r.printId + ":") ||
      !required.has(s.source) ||
      found.has(s.source) ||
      !s.slotId ||
      !s.revision ||
      slots.has(s.slotId) ||
      s.status !== "verified"
    )
      bad.add(s.source);
    found.add(s.source);
    slots.add(s.slotId);
    const index = actual.findIndex(
      (a) => a.kind === s.kind && (a.id === undefined || a.id === s.slotId),
    );
    if (index < 0) {
      bad.add(s.source);
      continue;
    }
    const a = actual.splice(index, 1)[0]!;
    if (
      a.quota !== s.quota ||
      a.traits.length !== s.traits.length ||
      a.traits.some((x, i) => x !== s.traits[i])
    )
      bad.add(s.source);
  }
  for (const ref of required) if (!found.has(ref)) bad.add(ref);
  for (const a of actual) bad.add(a.id ?? a.kind);
  return [...bad];
}
