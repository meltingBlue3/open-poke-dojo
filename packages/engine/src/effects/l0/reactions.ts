import { other } from "../../domain/content.js";
import type { CardInstanceId } from "../../domain/identity.js";
import { board } from "../../state/queries.js";
import type { InPlayEntityRecord } from "../../state/model.js";
import { reaction, type Trigger } from "../../triggers/queue.js";
import { type EngineTx, effectSeat, emit, pushFrame } from "./core.js";
import { canAffectTarget } from "../../modifiers/protection.js";
import { swap } from "./position.js";

export function trigger(
  tx: EngineTx,
  e: InPlayEntityRecord,
  card: CardInstanceId,
  type: Trigger["type"],
  originZone: Trigger["originZone"],
  timing: "immediate" | "batch" = "immediate",
) {
  const s = tx.s,
    p = s.players[effectSeat(tx)];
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
  if (timing === "immediate") drain(tx);
}

export function drain(tx: EngineTx, limit = Infinity) {
  const s = tx.s,
    p = s.players[effectSeat(tx)];
  while (s.triggers.length && limit-- > 0) {
    const t = s.triggers.shift()!,
      host = board(p).find((x) => x.id === t.entityId);
    if (!host) continue;
    const effect = reaction(s, host, t);
    if (
      effect === "switch" &&
      p.bench.indexOf(host) >= 0 &&
      p.active &&
      canAffectTarget(tx, p.active, { source: "ability", switching: true })
    )
      swap(tx, effectSeat(tx), p.bench.indexOf(host), "bench", { source: "ability" });
    if (
      effect === "devolve" &&
      board(s.players[other(effectSeat(tx))]).some((x) => x.layers.length > 1)
    )
      pushFrame(tx, [{ kind: "optional", nodes: [{ kind: "devolve" }] }], [t.card], "M");
  }
}
