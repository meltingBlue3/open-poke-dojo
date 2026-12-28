import type { CardInstanceId } from "../../domain/identity.js";
import { board } from "../../state/queries.js";
import { clone, type InPlayEntityRecord } from "../../state/model.js";
import { isDeferred, reactions, type Trigger } from "../../triggers/queue.js";
import { type EngineTx, emit, pushFrame, setWindow } from "./core.js";
import { canAffectTarget } from "../../modifiers/protection.js";
import { collectActiveScripts } from "../../behaviors/active.js";
import { checkTarget } from "./protection.js";
import { swap, countersOn } from "./position.js";

export function trigger(
  tx: EngineTx,
  e: InPlayEntityRecord,
  card: CardInstanceId,
  type: Trigger["type"],
  originZone: Trigger["originZone"],
  timing: "immediate" | "batch" = "immediate",
  retainedPoison = false,
) {
  const s = tx.s,
    p = s.players[s.instances[card]!.owner];
  const fact: Trigger = {
    type,
    originZone,
    card,
    entityId: e.id,
    formId: e.layers.at(-1)!.id,
    targetSlot: p.active === e ? "active" : "bench",
  };
  emit(tx, fact);
  s.triggers.push(fact);
  if (timing === "immediate") drain(tx, Infinity, retainedPoison);
}

export function drain(tx: EngineTx, limit = Infinity, retainedPoison = false) {
  const s = tx.s;
  while (limit-- > 0) {
    const index = s.triggers.findIndex((t) => !isDeferred(t));
    if (index < 0) break;
    const t = s.triggers.splice(index, 1)[0]!,
      seat = s.instances[t.card]!.owner,
      p = s.players[seat],
      host = board(p).find((x) => x.id === t.entityId);
    if (!host) continue;
    for (const { source, effect } of reactions(s, host, t, retainedPoison)) {
      if (effect.kind === "host_counters") {
        const n = effect.count;
        if (!Number.isSafeInteger(n) || n < 1) throw Error("invalid counter count");
        if (!checkTarget(tx, host, { source: effect.source, controller: source.seat }, n))
          countersOn(tx, seat, host, n);
        continue;
      }
      if (effect.kind === "switch_host") {
        if (
          p.bench.includes(host) &&
          p.active &&
          canAffectTarget(tx, p.active, {
            source: "ability",
            switching: true,
            controller: source.seat,
          })
        )
          swap(tx, seat, p.bench.indexOf(host), "bench", {
            source: "ability",
            controller: source.seat,
          });
        continue;
      }
      if (source.ability && t.type === "attached" && source.host !== host) {
        s.triggers.push({
          ...t,
          deferred: { source: source.card, seat: source.seat, nodes: clone(effect.nodes) },
        });
        continue;
      }
      const parent = s.stack.at(-1);
      if (parent) parent.nodes.push(...clone(effect.nodes));
      else pushFrame(tx, effect.nodes, [t.card], "M");
    }
  }
}

/** Consume one deferred reaction only after the enclosing action, prizes and promotion settle. */
export function drainMoved(tx: EngineTx): "frame" | "mutation" | undefined {
  const s = tx.s;
  while (s.triggers.length) {
    const t = s.triggers.shift()!;
    const host = board(s.players[s.instances[t.card]!.owner]).find((x) => x.id === t.entityId);
    if (!host) continue;
    if (t.deferred) {
      const pending = t.deferred;
      if (
        host.layers.at(-1)?.id !== t.formId ||
        !collectActiveScripts(s, "didAttachFromHand").some(
          ({ source }) =>
            source.ability && source.card === pending.source && source.seat === pending.seat,
        ) ||
        !canAffectTarget(tx, host, { source: "ability", controller: pending.seat })
      )
        continue;
      setWindow(tx, "K");
      pushFrame(
        tx,
        t.deferred.nodes,
        [t.deferred.source],
        "checkpoint",
        host.id,
        undefined,
        t.deferred.seat,
      );
      s.stack.at(-1)!.reaction = { entity: host.id, attachment: { card: t.card, form: t.formId } };
      return "frame";
    }
    if (t.type !== "moved_active") throw Error("undrained attachment or evolution");
    // The transition fact, not the final slot, establishes entry. The same form
    // can react even when a later step has already returned it to the Bench.
    if (s.checkpointOrigin === "checkup" || s.instances[t.card]!.owner !== s.current) continue;
    const next = entryReaction(tx, host, t);
    if (next) return next;
  }
}

function entryReaction(tx: EngineTx, host: InPlayEntityRecord, t: Trigger) {
  const s = tx.s;
  for (const { source, effect } of reactions(s, host, t, false)) {
    const usage = host.id + "/" + (source.ability?.id ?? source.card);
    const used = s.players[source.seat].entityAbilityUsed;
    if (used.includes(usage) || t.offered?.includes(usage) || effect.kind === "switch_host")
      continue;
    // The original fact also belongs to the event journal. Only the queue gets a cursor.
    s.triggers.unshift({ ...t, offered: [...(t.offered ?? []), usage] });
    if (effect.kind === "host_counters") {
      used.push(usage);
      if (!Number.isSafeInteger(effect.count) || effect.count < 1)
        throw Error("invalid counter count");
      if (!checkTarget(tx, host, { source: effect.source, controller: source.seat }, effect.count))
        countersOn(tx, source.seat, host, effect.count);
      return "mutation" as const;
    }
    setWindow(tx, "K");
    pushFrame(tx, effect.nodes, [source.card], "checkpoint", host.id, undefined, source.seat);
    s.stack.at(-1)!.reaction = { entity: host.id, usage };
    return "frame" as const;
  }
}
