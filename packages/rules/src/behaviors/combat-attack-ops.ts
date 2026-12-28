import {
  definition,
  other,
  pokemon,
  type CardScript,
  type ScriptParams,
} from "@open-poke-dojo/engine";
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

// Select only the named physical Pokémon Tool attached to the attacking Pokémon.
const optionalDiscardNamedToolReduction: CardScript = {
  id: "std.optional-discard-named-tool-reduction",
  validateParams: parameters({
    name: (v) => typeof v === "string" && v.trim().length > 0,
    amount: multipleOfTen(10, 1000),
  }),
  effectPrompt({ s, seat, prompt }, params) {
    const host = s.players[seat].active;
    if (!host) return null;
    return prompt.selectAttachments({
      seat,
      host: host.id,
      min: 0,
      max: 1,
      reason: "discard_tool",
      filter: (a) => a.role === "pokemon_tool" && definition(s, a.card).name === params?.name,
    });
  },
  effectExecute({ s, seat, ops, answer, result }, params) {
    const host = s.players[seat].active;
    const card = answer?.kind === "attachments" ? answer.cards[0] : undefined;
    if (!host || !card) return ops.flow.complete(result(0));
    const discarded = ops.board.detach({ seat, id: host.id }, card);
    if (discarded)
      ops.modifiers.add({
        side: "self",
        modifier: {
          kind: "damage_in",
          scope: "entity",
          duration: "until_end_of_opponent_next_turn",
          value: -Number(params?.amount),
          filter: { opponentAttackOnly: true },
        },
      });
    ops.flow.complete(result(discarded));
  },
};

function knockoutBasic(bench: boolean): CardScript {
  return {
    id: bench ? "std.knockout-opponent-bench-basic" : "std.knockout-opponent-active-basic",
    effectPrompt({ s, seat, prompt }) {
      return bench
        ? prompt.selectEntities({
            seat: other(seat),
            zone: "bench",
            reason: "damage_target",
            filter: (h) => pokemon(s, h).basic,
          })
        : null;
    },
    effectExecute({ s, seat, answer, ops, result }) {
      const targetSeat = other(seat),
        p = s.players[targetSeat];
      const h = bench
        ? p.bench.find((h) => answer?.kind === "entity" && answer.entity === h.id)
        : p.active;
      const n = Number(
        !!h && pokemon(s, h).basic && ops.board.knockOut({ seat: targetSeat, id: h.id }),
      );
      ops.flow.complete(result(n));
    },
  };
}

const stadiumPoison: CardScript = {
  id: "std.stadium-poison",
  canExecuteEffect: (s) => !!s.stadium,
  effectExecute({ s, seat, ops, result }) {
    if (s.stadium) ops.board.applyCondition(other(seat), { kind: "poison" });
    ops.flow.complete(result(s.stadium ? 1 : 0));
  },
};

export const combatAttackOpsScripts: readonly CardScript[] = [
  knockoutDefenderRecoil,
  optionalDiscardStadium,
  attackBenchDamage,
  optionalDiscardNamedToolReduction,
  knockoutBasic(false),
  knockoutBasic(true),
  stadiumPoison,
];
