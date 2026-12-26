import { flowOps } from "../operations.js";
import { other, type SeatId } from "../../domain/content.js";
import type { Position, PlayerPrompt, Decision } from "../../state/model.js";
import type { EffectNode, Side } from "../../resolution/frame.js";
import { handRefs, top } from "../../state/queries.js";
import { defineHandler, type EffectExecContext, type NodeOf } from "./types.js";

export const owner = (seat: SeatId, side: Side) => (side === "self" ? seat : other(seat));
export const indices = (length: number) => Array.from({ length }, (_, i) => i);
export function selectedCards(
  s: Position,
  seat: SeatId,
  prompt: PlayerPrompt,
  d: Decision | undefined,
) {
  const p = s.players[seat];
  if (
    d?.kind !== "select_cards" ||
    !prompt?.zone ||
    prompt.zone === "field" ||
    prompt.zone === "prizes" ||
    prompt.zone === "attachment"
  )
    throw Error("selection required");
  const { zone, candidates, options } = prompt;
  const pool = zone === "bench" ? p.bench.map(top) : s.players[prompt.targetSeat ?? seat][zone];
  const refs =
    zone === "hand" ? handRefs(s, seat) : (candidates?.map((c) => c.searchRef) ?? options);
  return d.cards.map((r) => pool[refs.indexOf(r)]!);
}

/** Consistent card-choice envelope; callers supply the exact rule-specific constraints. */
export function cardPrompt(
  base: Pick<PlayerPrompt, "seat" | "generation" | "max">,
  zone: NonNullable<PlayerPrompt["zone"]>,
  filterDesc: string,
  options: string[],
  bounds: number | Pick<PlayerPrompt, "min" | "max">,
  details: Partial<PlayerPrompt> = {},
): PlayerPrompt {
  return {
    ...base,
    kind: "select_cards",
    zone,
    filterDesc,
    options,
    ...(typeof bounds === "number" ? { min: bounds, max: bounds, exact: bounds } : bounds),
    ...details,
  };
}

// Synchronous effects without a prompt complete in one step. A void mutation
// retains the historical fixed count of one; a numeric result supplies the count.
export function completeHandler<K extends EffectNode["kind"]>(
  kind: K,
  run: (ctx: EffectExecContext, node: NodeOf<NoInfer<K>>) => number | void | { blocked: true },
) {
  return defineHandler(kind, {
    execute(ctx, node) {
      const outcome = run(ctx, node) ?? 1;
      flowOps.complete(
        ctx.tx,
        typeof outcome === "number" ? ctx.result(outcome) : ctx.result(0, outcome),
      );
    },
  });
}
