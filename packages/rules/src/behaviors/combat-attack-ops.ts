import { other, type CardScript, type ScriptParams } from "@open-poke-dojo/engine";
import { multipleOfTen, parameters, side } from "./parameters.js";

const knockoutDefenderRecoil: CardScript = {
  id: "std.knockout-defender-recoil",
  validateParams: parameters({ amount: multipleOfTen(10, 1000) }),
  effectExecute({ s, seat, ops, result }, p?: ScriptParams) {
    const rival = other(seat);
    const defender = s.players[rival].active;
    const user = s.players[seat].active;
    const marked = defender ? ops.board.knockOut({ seat: rival, id: defender.id }) : false;
    const actual =
      marked && user ? ops.board.dealAttackDamage({ seat, id: user.id }, Number(p!.amount)) : 0;
    ops.flow.complete(result(actual, { blocked: !marked }));
  },
};

const optionalDiscardStadium: CardScript = {
  id: "std.optional-discard-stadium",
  effectPrompt: ({ s, prompt }) =>
    s.stadium ? prompt.choose({ values: [0, 1], reason: "optional_stadium_discard" }) : null,
  effectExecute({ s, ops, answer, result }) {
    const discard = !!s.stadium && answer?.kind === "option" && answer.option === 1;
    ops.flow.complete(result(Number(discard && ops.board.discardStadium())));
  },
};

const attackBenchDamage: CardScript = {
  id: "std.attack-bench-damage",
  validateParams: parameters({ side, amount: multipleOfTen(10, 1000) }),
  effectPrompt({ s, seat, prompt }, p?: ScriptParams) {
    const own = p?.side === "self";
    const targetSeat = own ? seat : other(seat);
    if (!s.players[targetSeat].bench.length) return null;
    return prompt.selectEntities({
      seat: targetSeat,
      zone: "bench",
      reason: own ? "own_bench_damage" : "damage_target",
    });
  },
  effectExecute({ s, seat, ops, answer, result }, p?: ScriptParams) {
    const targetSeat = p?.side === "self" ? seat : other(seat);
    if (!s.players[targetSeat].bench.length || answer?.kind !== "entity")
      return ops.flow.complete(result(0));
    const actual = ops.board.dealAttackDamage(
      { seat: targetSeat, id: answer.entity },
      Number(p!.amount),
    );
    ops.flow.complete(result(actual));
  },
};

export const combatAttackOpsScripts: readonly CardScript[] = [
  knockoutDefenderRecoil,
  optionalDiscardStadium,
  attackBenchDamage,
];
