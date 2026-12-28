import {
  definition,
  Energy,
  other,
  pokemon,
  type CardInstanceId,
  type CardScript,
  type ScriptState,
  type SeatId,
} from "@open-poke-dojo/engine";

function basicEnergy(s: ScriptState, c: CardInstanceId) {
  const d = definition(s, c);
  return d.category === "energy" && d.basic;
}

function nBench(s: ScriptState, seat: SeatId) {
  return s.players[seat].bench.filter((h) => pokemon(s, h).name.startsWith("N的"));
}

const ppUp: CardScript = {
  id: "std.n-pp-up",
  canExecuteEffect: (s, seat) =>
    nBench(s, seat).length > 0 && s.players[seat].discard.some((c) => basicEnergy(s, c)),
  effectPrompt({ s, seat, frame, prompt }) {
    const targets = nBench(s, seat);
    if (frame.stepState) {
      return prompt.selectEntities({
        seat,
        zone: "bench",
        reason: "attach_energy",
        filter: (h) => targets.includes(h),
      });
    }
    return prompt.selectCards({
      seat,
      zone: "discard",
      reason: "basic_energy",
      max: 1,
      filter: (c) => basicEnergy(s, c),
    });
  },
  effectExecute({ s, seat, frame, answer, ops, result }) {
    if (answer?.kind === "cards") return ops.flow.setStepState({ card: answer.cards[0] });
    const data = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    const card = s.players[seat].discard.find((c) => c === data?.card && basicEnergy(s, c));
    if (answer?.kind !== "entity" || card === undefined) throw Error("missing PP Up choice");
    ops.flow.complete(result(ops.board.attach({ seat, id: answer.entity }, card, "discard")));
  },
  effectValidateStepState(s, f, d) {
    return (
      Object.keys(d).length === 1 &&
      nBench(s, f.controller).length > 0 &&
      s.players[f.controller].discard.some((c) => c === d.card && basicEnergy(s, c))
    );
  },
};

const headband: CardScript = {
  id: "std.hop-headband",
  // Reduce the final Colorless requirement, including added costs.
  priority: 10,
  onQueryAttackCost({ s, host, user, cost }) {
    if (!host || host !== user || !pokemon(s, host).name.startsWith("赫普的")) return;
    const i = cost.indexOf(Energy.Colorless);
    if (i >= 0) return cost.filter((_, index) => i !== index);
  },
};

const hopTown: CardScript = {
  id: "std.hop-active-damage",
  onQueryDamage({ s, step, user, defender }) {
    if (
      step === "D2" &&
      pokemon(s, user).name.startsWith("赫普的") &&
      defender === s.players[other(s.current)].active
    )
      return { delta: 30 };
  },
};

const sandwich: CardScript = {
  id: "std.arven-sandwich",
  canExecuteEffect: (s, seat) => !!s.players[seat].active?.damageCounters,
  effectExecute({ s, seat, ops, result }) {
    const host = s.players[seat].active;
    const amount = host && pokemon(s, host).name.startsWith("派帕的") ? 100 : 30;
    ops.flow.complete(result(host ? ops.board.heal({ seat, id: host.id }, amount) : 0));
  },
};

const pearl: CardScript = {
  id: "std.lillie-pearl",
  wouldKnockOut({ s, seat, host, target, victim, byAttackDamage }) {
    if (
      host &&
      host === target &&
      seat === victim &&
      seat !== s.current &&
      byAttackDamage &&
      pokemon(s, host).name.startsWith("莉莉艾的")
    )
      return { prizeDelta: -1 };
  },
};

const hypnosis: CardScript = {
  id: "std.rocket-hypnosis",
  didTakeAttackDamage({ s, seat, host, target, damage }) {
    return (
      damage > 0 &&
      !!host &&
      host === target &&
      target === s.players[seat].active &&
      pokemon(s, host).name.startsWith("火箭队的")
    );
  },
  effectExecute({ s, seat, ops, result }) {
    const rival = other(seat);
    const attacker = s.players[rival].active;
    if (!attacker || attacker.id !== s.progress.strike?.user) return ops.flow.complete(result(0));
    ops.board.applyCondition(rival, { kind: "sleep" });
    ops.flow.complete(result(1));
  },
};

export const m719aField: readonly CardScript[] = [
  ppUp,
  headband,
  hopTown,
  sandwich,
  pearl,
  hypnosis,
];
