import type { CardInstanceId } from "../../domain/identity.js";
import { board } from "../../state/queries.js";
import { clone, type InPlayEntityRecord } from "../../state/model.js";
import { reactions, type Trigger } from "../../triggers/queue.js";
import { type EngineTx, effectSeat, emit, pushFrame } from "./core.js";
import { canAffectTarget } from "../../modifiers/protection.js";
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
  const s = tx.s,
    p = s.players[effectSeat(tx)];
  while (s.triggers.length && limit-- > 0) {
    const t = s.triggers.shift()!,
      host = board(p).find((x) => x.id === t.entityId);
    if (!host) continue;
    for (const effect of reactions(s, host, t, retainedPoison)) {
      if (effect.kind === "host_counters") {
        const n = effect.count;
        if (!Number.isSafeInteger(n) || n < 1) throw Error("invalid counter count");
        if (!checkTarget(tx, host, { source: effect.source }, n))
          countersOn(tx, effectSeat(tx), host, n);
        continue;
      }
      if (effect.kind === "switch_host") {
        if (
          p.bench.includes(host) &&
          p.active &&
          canAffectTarget(tx, p.active, { source: "ability", switching: true })
        )
          swap(tx, effectSeat(tx), p.bench.indexOf(host), "bench", { source: "ability" });
        continue;
      }
      const parent = s.stack.at(-1);
      if (parent) parent.nodes.push(...clone(effect.nodes));
      else pushFrame(tx, effect.nodes, [t.card], "M");
    }
  }
}
