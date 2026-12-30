import {
  board,
  Energy,
  other,
  queryEffectiveEnergyUnits,
  type CardScript,
} from "@open-poke-dojo/engine";

const scatter: CardScript = {
  id: "std.scatter-six-hits",
  effectValidateStepState(s, frame, data) {
    const picks = data.picks;
    const targets = board(s.players[other(frame.controller)]);
    return (
      Object.keys(data).length === 1 &&
      Array.isArray(picks) &&
      picks.length > 0 &&
      picks.length < 6 &&
      picks.every((id) => targets.some((h) => h.id === id))
    );
  },
  effectPrompt: ({ seat, prompt }) =>
    prompt.selectEntities({ seat: other(seat), zone: "board", reason: "damage_target" }),
  effectExecute({ s, seat, frame, answer, ops, result }) {
    if (answer?.kind !== "entity") return ops.flow.complete(result(0));
    const prior = frame.stepState?.kind === "behavior" ? frame.stepState.data.picks : [];
    const picks = [...(Array.isArray(prior) ? prior : []), answer.entity];
    if (picks.length < 6) return ops.flow.setStepState({ picks });
    const rival = other(seat);
    let total = 0;
    for (const { id } of board(s.players[rival])) {
      const times = picks.filter((p) => p === id).length;
      if (times) total += ops.board.dealAttackDamage({ seat: rival, id }, 20 * times);
    }
    ops.flow.complete(result(total));
  },
};

export const conditionalDamageScripts: readonly CardScript[] = [
  scatter,
  {
    id: "std.optional-recoil-boost",
    effectPrompt: ({ prompt }) => prompt.choose({ values: [0, 1], reason: "optional_recoil" }),
    effectExecute({ s, seat, answer, ops, result }) {
      const rival = other(seat),
        target = s.players[rival].active,
        user = s.players[seat].active;
      const boost = answer?.kind === "option" && answer.option === 1;
      const actual = target
        ? ops.board.dealAttackDamage({ seat: rival, id: target.id }, boost ? 80 : 50)
        : 0;
      if (boost && user) ops.board.dealAttackDamage({ seat, id: user.id }, 30);
      ops.flow.complete(result(actual));
    },
  },
  {
    id: "std.stadium-bench-blast",
    effectExecute({ s, seat, ops, result }) {
      if (!s.stadium) return ops.flow.complete(result(0));
      const rival = other(seat);
      for (const { id } of s.players[rival].bench)
        ops.board.dealAttackDamage({ seat: rival, id }, 30);
      ops.flow.complete(result(Number(ops.board.discardStadium())));
    },
  },
  {
    id: "std.low-deck-bench-blast",
    effectPrompt({ s, seat, prompt }) {
      const rival = other(seat);
      return s.players[seat].deck.length <= 3
        ? prompt.selectGroup({
            seat: rival,
            zone: "bench",
            reason: "damage_target",
            count: Math.min(2, s.players[rival].bench.length),
          })
        : null;
    },
    effectExecute({ seat, ops, answer, result }) {
      const targets = answer?.kind === "entities" ? answer.entities : [];
      for (const id of targets) ops.board.dealAttackDamage({ seat: other(seat), id }, 120);
      ops.flow.complete(result(targets.length));
    },
  },
  {
    id: "std.darkness-power",
    onQueryMaxHp: ({ s, host, target }) =>
      host === target &&
      queryEffectiveEnergyUnits(s, target).some((u) => u.includes(Energy.Darkness))
        ? 100
        : 0,
    onQueryDamage({ s, seat, host, user, defender, step }) {
      if (
        step === "D2" &&
        host === user &&
        defender === s.players[other(seat)].active &&
        queryEffectiveEnergyUnits(s, user).some((u) => u.includes(Energy.Darkness))
      )
        return { delta: 100 };
    },
  },
];
