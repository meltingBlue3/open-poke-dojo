import {
  attachmentUnits,
  type CardScript,
  type AttachmentRecord,
  type InPlayEntityRecord,
  type CardInstanceId,
  type InPlayEntityId,
  type ScriptState,
  type ScriptParams,
  type SeatId,
  Unresolved,
} from "@open-poke-dojo/engine";
import { parameters } from "./parameters.js";

const energy = (
  s: ScriptState,
  h: InPlayEntityRecord,
  a: AttachmentRecord,
  params?: ScriptParams,
) =>
  (a.role === "basic_energy" || (!params?.basicOnly && a.role === "special_energy")) &&
  (params?.count === "all" || attachmentUnits(s, h, a).length > 0);
const eligible = (s: ScriptState, seat: SeatId, params?: ScriptParams) =>
  s.players[seat].active?.attachments
    .filter((a) => energy(s, s.players[seat].active!, a, params))
    .map((a) => a.card) ?? [];
const required = (pool: readonly unknown[], params?: ScriptParams) =>
  Math.min(pool.length, params?.count === "all" ? pool.length : Number(params?.count));

function plan(
  s: ScriptState,
  seat: SeatId,
  params: ScriptParams | undefined,
  data: Record<string, unknown>,
) {
  const pool = eligible(s, seat, params);
  const { cards, assigned } = data;
  const p = s.players[seat];
  if (
    Object.keys(data).length !== 2 ||
    !Array.isArray(cards) ||
    !Array.isArray(assigned) ||
    !p.active ||
    !p.bench.length ||
    !cards.length ||
    cards.length !== required(pool, params) ||
    new Set(cards).size !== cards.length ||
    !cards.every((c) => pool.includes(c)) ||
    assigned.length >= cards.length ||
    (!params?.spread && assigned.length !== 0) ||
    !assigned.every((id) => p.bench.some((h) => h.id === id))
  )
    return;
  return { cards: cards as CardInstanceId[], assigned: assigned as InPlayEntityId[] };
}

// Route selected complete Energy cards, freeze all targets before mutation, and validate cold restoration.
const transferSource: CardScript = {
  id: "std.transfer-source-energy",
  validateParams: parameters({
    count: (v) => v === "all" || v === 1,
    spread: (v) => v === undefined || v === true,
    basicOnly: (v) => v === undefined || v === true,
  }),
  effectValidateStepState: (s, f, data, params) => !!plan(s, f.controller, params, data),
  effectPrompt({ s, seat, frame, prompt }, params) {
    const p = s.players[seat];
    const pool = eligible(s, seat, params);
    if (!p.active || !pool.length || !p.bench.length) return null;
    if (frame.stepState?.kind === "behavior" || params?.count === "all")
      return prompt.selectEntities({ seat, zone: "bench", reason: "energy_move_target" });
    const count = required(pool, params);
    return prompt.selectAttachments({
      seat,
      host: p.active.id,
      reason: "move_energy",
      min: count,
      max: count,
      filter: (a, h) => energy(s, h, a, params),
    });
  },
  effectProjectPromptMeta(s, f, kind, seat, params) {
    if (kind !== "entity" || seat !== f.controller || !params?.spread) return;
    const data =
      f.stepState?.kind === "behavior" ? plan(s, seat, params, f.stepState.data) : undefined;
    const card = data ? data.cards[data.assigned.length] : eligible(s, seat, params)[0];
    if (card) return { kind: "energy", energyPrint: s.instances[card]!.printId };
  },
  effectExecute({ s, seat, frame, ops, answer, result }, params) {
    if (!answer) return ops.flow.complete(result(0));
    if (answer.kind === "attachments")
      return ops.flow.setStepState({ cards: answer.cards, assigned: [] });
    if (answer.kind !== "entity") throw new Unresolved("invalid Energy transfer");
    const source = s.players[seat].active;
    if (!source) throw new Unresolved("missing Energy source");
    const data =
      frame.stepState?.kind === "behavior"
        ? plan(s, seat, params, frame.stepState.data)
        : { cards: eligible(s, seat, params), assigned: [] as InPlayEntityId[] };
    if (!data) throw new Unresolved("invalid persisted Energy allocation");
    const assigned = [...data.assigned, answer.entity];
    if (params?.spread && assigned.length < data.cards.length)
      return ops.flow.setStepState({ cards: data.cards, assigned });
    let moved = 0;
    for (const [i, card] of data.cards.entries()) {
      const id = params?.spread ? assigned[i]! : answer.entity;
      if (ops.board.transfer({ seat, id: source.id }, { seat, id }, card)) moved++;
    }
    ops.flow.complete(
      result(moved, {
        selectedCards: data.cards,
        selectedTargets: [...new Set(assigned)],
        blocked: moved !== data.cards.length,
      }),
    );
  },
};

export const sourceEnergyRoutingScripts: readonly CardScript[] = [transferSource];
