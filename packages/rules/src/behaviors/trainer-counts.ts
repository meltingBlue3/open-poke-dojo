import {
  board,
  other,
  pokemon,
  queryStaticConditionImmunity,
  type CardScript,
  type ScriptState,
  type SeatId,
  type ConditionSpec,
} from "@open-poke-dojo/engine";

const ancientCount = (s: ScriptState, seat: SeatId) =>
  board(s.players[seat]).filter((e) => pokemon(s, e).ruleTags?.includes("ancient")).length;

function conditionsChange(s: ScriptState, seat: SeatId) {
  const target = s.players[other(seat)].active;
  if (!target) return false;
  const def = pokemon(s, target);
  if (def.immuneConditions || { ...def.protections, ...target.protections }.preventTrainerEffects)
    return false;
  const permitted = (kind: ConditionSpec["kind"]) => !queryStaticConditionImmunity(s, target, kind);
  return (
    (target.conditions.burn?.counters !== 2 && permitted("burn")) ||
    ((target.conditions.exclusive?.kind !== "confusion" ||
      target.conditions.exclusive.selfDamageCounters !== 3) &&
      permitted("confusion"))
  );
}

export const trainerCountsScripts: readonly CardScript[] = [
  {
    id: "std.draw-own-ancient-count",
    canExecuteEffect: (s, seat) => s.players[seat].deck.length > 0 && ancientCount(s, seat) > 0,
    effectExecute: ({ s, seat, ops, result }) =>
      ops.flow.complete(result(ops.zones.draw(seat, ancientCount(s, seat)))),
  },
  {
    id: "std.burn-confuse-opponent-active",
    canExecuteEffect: conditionsChange,
    effectExecute: ({ ops }) =>
      ops.flow.pushSubFrame([
        { kind: "condition", side: "opponent", spec: { kind: "burn" } },
        { kind: "condition", side: "opponent", spec: { kind: "confusion" } },
      ]),
  },
];
