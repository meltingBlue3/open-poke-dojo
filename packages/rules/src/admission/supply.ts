import { lookup, other, type CardDefinition } from "@open-poke-dojo/engine";
import { walk } from "./effects.js";
import type { PermissionLookup } from "./permissions.js";
import type {
  AdmissionCatalog,
  SupplyPath,
  PairIssue,
  RosterCopy,
  SlotReview,
  AcquisitionPermission,
} from "./types.js";

interface Origin {
  copy: RosterCopy;
  def: CardDefinition;
  slot: SlotReview;
}
type Hop = Pick<
  SupplyPath,
  "actor" | "host" | "zone" | "window" | "via" | "parents" | "caller" | "node"
>;
interface Host {
  name: string;
  isV: boolean;
  index: number;
  prior: Pick<Host, "name" | "index" | "isV">[];
}
function windowFor(slot: SlotReview): SupplyPath["window"] {
  if (slot.kind.endsWith("attack")) return "A5";
  if (
    slot.kind.endsWith("ability") &&
    !slot.traits.some((x) => ["search", "heal", "harmony", "embrace"].includes(x))
  )
    return "continuous";
  return "M";
}
function roleFor({ def, slot }: Origin, hop: Hop): SupplyPath["role"] {
  if (hop.zone === "in_play") return "pokemon";
  if (hop.zone === "attachment" && def.asAttachment) return def.asAttachment;
  if (def.category === "energy") return def.basic ? "basic_energy" : "special_energy";
  if (hop.zone === "attachment" || slot.kind.startsWith("grant_")) return "pokemon_tool";
  return def.category;
}
function effects({ def: d, slot: s }: Origin) {
  if (s.kind === "trainer" && d.category === "trainer") return d.effect;
  if (!s.kind.endsWith("attack")) return [];
  const mon = d.category === "pokemon" ? d : d.asPokemon;
  const attacks = s.kind === "grant_attack" ? d.grantedAttacks : mon?.attacks;
  return attacks?.find((a) => a.id === s.slotId)?.a5Effect ?? [];
}
export function expandSupply(
  c: AdmissionCatalog,
  copies: RosterCopy[],
  paths: SupplyPath[],
  spend: () => void,
  deny: (issue: PairIssue, restricted?: boolean) => void,
  resolve: PermissionLookup,
) {
  const origins: Origin[] = [];
  const seen = new Map<string, number>();
  const hosts: Host[] = [];
  const held: number[] = [];
  const supporters: number[] = [];
  const rewriters: number[] = [];
  const loans: number[] = [];
  const evolutions: Origin[][] = [];
  const grants = new Map<string, Origin[]>();
  const candies: number[] = [];
  const dreams = new Set(
    copies.filter((p) => lookup(c.content, p.printId).prizeEffect === "dream").map((p) => p.owner),
  );
  const canDevolve = copies.some((p) =>
    c.prints[p.printId]!.slots.some((s) => s.traits.includes("devolve")),
  );
  function record(o: Origin, hop: Hop, permission?: string) {
    spend();
    const { slot: s, copy, def } = o;
    const key = JSON.stringify([copy.id, s.source, hop]);
    const old = seen.get(key);
    if (old !== undefined) return old;
    const id = paths.length;
    seen.set(key, id);
    const privatePath = hop.zone === "hand" || hop.parents.some((j) => paths[j]!.private);
    const outer = paths[hop.parents[0]!];
    const loan = ["rival_hand", "own_hand", "rival_discard", "borrow_rewritten"].includes(hop.via);
    const quota = loan
      ? outer?.quota
      : (s.quota ??
        (def.category === "trainer" && def.subtype === "supporter"
          ? "player:supporter"
          : undefined));
    const quotaKey = loan
      ? outer?.quotaKey
      : quota === "entity"
        ? hop.host + "/" + s.slotId
        : hop.actor + ":" + quota;
    paths.push({
      ...hop,
      role: roleFor(o, hop),
      entity: copy.id,
      printId: copy.printId,
      owner: copy.owner,
      definitionId: def.definitionId,
      definitionRevision: c.prints[copy.printId]!.revision,
      source: s.source,
      slotId: s.slotId,
      slotRevision: s.revision,
      private: privatePath,
      ...(quota && quotaKey ? { quota, quotaKey } : {}),
      ...(permission ? { permission } : {}),
    });
    origins.push(o);
    if (s.traits.includes("rewrite")) rewriters.push(id);
    return id;
  }
  function acquire(
    o: Origin,
    via: AcquisitionPermission["via"],
    parents: number[],
    hop: Omit<Hop, "via" | "parents">,
    rewriter?: SupplyPath,
  ) {
    const caller = paths[parents[0]!]!;
    const p = resolve(caller, o.slot, c.prints[o.copy.printId]!.revision, via, hop.node, rewriter);
    const index = record(o, { ...hop, via, parents, caller: caller.source }, p?.id);
    if (!p || p.status !== "verified") {
      deny(
        {
          id: p?.id ?? via,
          reason: p ? "permission_denied" : "missing_permission",
          paths: [...parents, index],
        },
        p?.status === "restricted",
      );
    }
    return index;
  }

  // Seed each physical copy once. Granted slots require an actual carrier.
  for (const copy of copies) {
    const def = lookup(c.content, copy.printId);
    const entries = c.prints[copy.printId]!.slots.map((slot) => ({ slot, copy, def }));
    grants.set(
      copy.id,
      entries.filter((o) => o.slot.kind.startsWith("grant_")),
    );
    const mon = def.category === "pokemon" ? def : def.asPokemon;
    const native = entries.filter((o) => !o.slot.kind.startsWith("grant_"));
    if (mon && !mon.basic) {
      evolutions.push(native.filter((x) => x.slot.kind !== "attachment"));
      // Alternate deployment and V-UNION require their own reviewed routes.
      const alternate =
        (mon.setup && mon.setup !== "ban") || (dreams.has(copy.owner) && mon.setup !== "ban");
      if (
        alternate ||
        def.asPokemon ||
        mon.vunionGroup ||
        mon.stage === "vunion" ||
        (!mon.evolvesFrom && !mon.skipFrom)
      )
        deny({ id: copy.id, reason: "unproven_form", paths: [] });
    }
    let host: number | undefined;
    for (const o of native) {
      const kind = o.slot.kind;
      const board = kind.endsWith("attack") || kind.endsWith("ability");
      if (board && !mon?.basic) continue;
      const index = record(o, {
        via: kind.startsWith("form_") ? "form" : "native",
        actor: copy.owner,
        host: copy.id,
        zone: board ? "in_play" : "hand",
        window: windowFor(o.slot),
        parents: [],
      });
      if (board) host ??= index;
      if (kind === "trainer" && def.candy) candies.push(index);
      if (kind === "trainer" && def.category === "trainer" && def.subtype === "supporter")
        supporters.push(index);
      if (
        kind === "attachment" ||
        (kind === "trainer" && def.category === "trainer" && def.subtype === "pokemon_tool") ||
        kind === "energy"
      )
        held.push(index);
    }
    if (host !== undefined && mon)
      hosts.push({
        name: mon.name,
        isV: !!mon.ruleTags?.includes("V"),
        index: host,
        prior: [],
      });
    if (grants.get(copy.id)!.length && !held.some((i) => paths[i]!.entity === copy.id))
      deny({ id: copy.id, reason: "missing_carrier", paths: [] });
  }
  // Each queue item represents a possible stack, with no repeated entity.
  // A tool's name condition applies when it is attached. Later forms keep it.
  for (const h of hosts) {
    const base = paths[h.index]!;
    const chain = [...h.prior, { index: h.index, name: h.name, isV: h.isV }];
    const contains = (id: string) => chain.some((f) => paths[f.index]!.entity === id);
    for (const choices of evolutions) {
      spend();
      const target = choices[0];
      if (!target || target.copy.owner !== base.actor || contains(target.copy.id)) continue;
      const d = target.def;
      if (d.category !== "pokemon") continue;
      const direct = d.evolvesFrom === h.name;
      const skip = d.stage === "stage2" && d.skipFrom === h.name;
      const ways: number[][] = direct ? [[h.index]] : [];
      if (skip)
        for (const candy of candies)
          if (paths[candy]!.actor === base.actor) ways.push([h.index, candy]);
      for (const parents of ways) {
        let index: number | undefined;
        for (const o of choices) {
          const id = acquire(o, "evolution", parents, {
            host: base.host,
            actor: base.actor,
            zone: "in_play",
            window: windowFor(o.slot),
          });
          index ??= id;
        }
        if (index !== undefined)
          hosts.push({ name: d.name, isV: !!d.ruleTags?.includes("V"), index, prior: chain });
      }
    }
    for (const index of held) {
      spend();
      const o = origins[index]!;
      if (o.copy.owner !== base.actor || contains(o.copy.id)) continue;
      const name = o.def.hostName;
      const carrier = name && o.def.category !== "energy" ? chain.find((f) => f.name === name) : h;
      if (!carrier) continue;
      const hop = {
        host: base.host,
        actor: base.actor,
        zone: "attachment" as const,
        window: "continuous" as const,
      };
      const attachment = record(o, { ...hop, via: "attachment", parents: [index, carrier.index] });
      const isTool = o.def.asAttachment
        ? o.def.asAttachment === "pokemon_tool"
        : o.def.category === "trainer" && o.def.subtype === "pokemon_tool";
      if (!isTool) continue;
      const recipients = canDevolve && carrier.index === h.index ? [h, ...h.prior] : [h];
      for (const recipient of recipients)
        for (const grant of grants.get(o.copy.id) ?? []) {
          if (grant.slot.kind === "grant_ability" && !recipient.isV) continue;
          acquire(grant, "grant", [recipient.index, attachment], {
            ...hop,
            window: windowFor(grant.slot),
          });
        }
    }
  }

  // All acquisition sites are visited, including those inside optional/random
  // branches. The current interpreter rejects nested loans and borrowed costs.
  for (const [i, p] of paths.entries()) {
    if (p.via === "attachment") continue;
    const nested = p.via === "own_hand" || p.via === "rival_hand" || p.via === "rival_discard";
    for (const { effect, node } of walk(effects(origins[i]!))) {
      spend();
      if (nested && (effect.kind === "borrow" || effect.kind === "pay_discard_cost")) {
        deny({ id: p.source, reason: "unproven_loan", paths: [i] });
        continue;
      }
      if (effect.kind !== "borrow") continue;
      const via = effect.from;
      const side = via === "own_hand" ? p.actor : other(p.actor);
      for (const j of supporters) {
        spend();
        const o = origins[j]!;
        if (o.copy.owner !== side || p.entity === o.copy.id) continue;
        const id = acquire(o, via, [i, j], {
          host: p.host,
          actor: p.actor,
          node,
          zone: via === "rival_discard" ? "discard" : "hand",
          window: p.window,
        });
        if (via === "rival_hand") loans.push(id);
      }
    }
  }
  // A new body is read only in hand, never in the discard pile. Proving the
  // two direct interactions separately cannot authorize a three-source read.
  for (const i of rewriters) {
    const r = paths[i]!;
    for (const j of supporters) {
      spend();
      const p = paths[j]!;
      if (r.actor !== p.owner)
        acquire(origins[j]!, "rewrite", [i, j], {
          actor: p.actor,
          host: p.host,
          zone: "hand",
          window: p.window,
        });
    }
    for (const j of loans) {
      spend();
      const p = paths[j]!;
      if (r.actor !== p.owner)
        acquire(
          origins[j]!,
          "borrow_rewritten",
          [p.parents[0]!, j, i],
          {
            actor: p.actor,
            host: p.host,
            zone: "hand",
            window: p.window,
            ...(p.node ? { node: p.node } : {}),
          },
          r,
        );
    }
  }
  return origins;
}
