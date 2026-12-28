import {
  board,
  canAttachEnergy,
  definition,
  Energy,
  isSourceHost,
  other,
  pokemon,
  queryEffectiveAbilities,
  queryEffectiveEnergyUnits,
  remainingPrizes,
  type CardScript,
  type InPlayEntityRecord,
  type ScriptState,
  type SeatId,
} from "@open-poke-dojo/engine";
import { basicType } from "./energy-filters.js";

function namedHandAttachment(one: boolean): CardScript {
  const prefix = one ? "奇树的" : "阿响的";
  const attribute = one ? Energy.Lightning : Energy.Fire;
  const max = one ? 1 : 2;
  const cards = (s: ScriptState, seat: SeatId, h: InPlayEntityRecord) =>
    s.players[seat].hand.filter(
      (c) => basicType(s, c) === attribute && canAttachEnergy(s, h, definition(s, c), "hand"),
    );
  const hosts = (s: ScriptState, seat: SeatId) =>
    (one ? board(s.players[seat]) : s.players[seat].bench).filter(
      (h) => pokemon(s, h).name.startsWith(prefix) && cards(s, seat, h).length > 0,
    );
  return {
    id: one ? "std.iono-hand-lightning" : "std.ethan-hand-fire",
    tactic: "attach_energy",
    canExecuteEffect: (s, seat) => hosts(s, seat).length > 0,
    effectPrompt({ s, seat, frame, prompt }) {
      const data = frame.stepState?.kind === "behavior" && frame.stepState.data;
      if (!data)
        return prompt.selectEntities({
          seat,
          zone: one ? "board" : "bench",
          reason: "attach",
          filter: (h) => hosts(s, seat).includes(h),
        });
      const h = hosts(s, seat).find((h) => h.id === data.host)!;
      return prompt.selectCards({
        seat,
        zone: "hand",
        min: one ? 1 : 0,
        max,
        reason: "attach_energy",
        filter: (c) => cards(s, seat, h).includes(c),
      });
    },
    effectExecute({ s, seat, answer, frame, ops, result }) {
      if (answer?.kind === "entity") return ops.flow.setStepState({ host: answer.entity });
      if (frame.stepState?.kind !== "behavior" || answer?.kind !== "cards")
        throw Error("Missing hand attachment choice");
      const data = frame.stepState.data;
      const id = hosts(s, seat).find((h) => h.id === data.host)!.id;
      ops.flow.complete(
        result(answer.cards.reduce((n, c) => n + ops.board.attach({ seat, id }, c, "hand"), 0)),
      );
    },
    effectValidateStepState: (s, f, d) =>
      Object.keys(d).length === 1 && hosts(s, f.controller).some((h) => h.id === d.host),
  };
}

const absorbs: CardScript = {
  id: "std.magnetic-absorption",
  canExecuteEffect(s, seat, source) {
    const h = board(s.players[seat]).find((h) => isSourceHost(h, source));
    return (
      !!h &&
      remainingPrizes(s.players[other(seat)]) <= 4 &&
      s.players[seat].discard.some(
        (c) =>
          basicType(s, c) === Energy.Fighting && canAttachEnergy(s, h, definition(s, c), "discard"),
      )
    );
  },
  effectExecute({ ops, result }) {
    ops.flow.complete(result(0));
  },
};

function fireBenchTargets(): CardScript {
  const hosts = (s: ScriptState, seat: SeatId) => s.players[seat].bench;
  const cap = (s: ScriptState, seat: SeatId) => Math.min(3, hosts(s, seat).length);
  const targets = (s: ScriptState, seat: SeatId, d: Record<string, unknown>) =>
    Array.isArray(d.targets) &&
    d.targets.length > 0 &&
    d.targets.length <= cap(s, seat) &&
    new Set(d.targets).size === d.targets.length &&
    d.targets.every((id) => hosts(s, seat).some((h) => h.id === id));
  return {
    id: "std.fire-to-chosen-bench",
    effectPrompt({ s, seat, frame, prompt }) {
      const d = frame.stepState?.kind === "behavior" && frame.stepState.data;
      if (!d)
        return cap(s, seat)
          ? prompt.choose({
              values: Array.from({ length: cap(s, seat) + 1 }, (_, i) => i),
              reason: "bench_count",
            })
          : null;
      if (typeof d.count === "number")
        return prompt.selectGroup({ seat, zone: "bench", count: d.count, reason: "attach" });
      const h = hosts(s, seat).find((h) => Array.isArray(d.targets) && h.id === d.targets[0])!;
      return prompt.selectCards({
        seat,
        zone: "deck",
        reason: "basic_energy",
        min: 0,
        max: 1,
        revealAllToActor: true,
        confirmEmpty: true,
        filter: (c) =>
          basicType(s, c) === Energy.Fire && canAttachEnergy(s, h, definition(s, c), "deck"),
      });
    },
    effectExecute({ s, seat, frame, answer, ops, result }) {
      if (answer?.kind === "option" && answer.option > 0)
        return ops.flow.setStepState({ count: answer.option });
      if (answer?.kind === "entities")
        return ops.flow.setStepState({ targets: answer.entities, attached: 0 });
      const d = frame.stepState?.kind === "behavior" && frame.stepState.data;
      if (d && Array.isArray(d.targets)) {
        const first = d.targets[0];
        const id = hosts(s, seat).find((h) => h.id === first)!.id,
          c = answer?.kind === "cards" && answer.cards[0];
        const attached = Number(d.attached) + (c ? ops.board.attach({ seat, id }, c, "deck") : 0);
        if (d.targets.length > 1)
          return ops.flow.setStepState({ targets: d.targets.slice(1), attached });
        ops.flow.shuffle(seat);
        return ops.flow.complete(result(attached));
      }
      ops.flow.shuffle(seat);
      ops.flow.complete(result(0));
    },
    effectValidateStepState(s, f, d) {
      if ("count" in d)
        return (
          Object.keys(d).length === 1 &&
          typeof d.count === "number" &&
          Number.isInteger(d.count) &&
          d.count >= 1 &&
          d.count <= cap(s, f.controller)
        );
      return (
        Object.keys(d).length === 2 &&
        Array.isArray(d.targets) &&
        Number.isInteger(d.attached) &&
        Number(d.attached) >= 0 &&
        Number(d.attached) + d.targets.length <= 3 &&
        targets(s, f.controller, d)
      );
    },
  };
}
export const m718bScripts: readonly CardScript[] = [
  namedHandAttachment(true),
  namedHandAttachment(false),
  absorbs,
  fireBenchTargets(),
  {
    id: "std.block-effective-ability-damage",
    onQueryDamage: ({ s, seat, host, user, defender, step }) =>
      host === defender &&
      seat !== s.current &&
      step === "D6" &&
      queryEffectiveAbilities(s, user).length
        ? { prevent: true }
        : undefined,
  },
  {
    id: "std.poisoned-attacker-130",
    onQueryDamage: ({ zone, step, user }) =>
      zone === "attack" && step === "D1" && user.conditions.poison ? { delta: 130 } : undefined,
  },
  {
    id: "std.free-retreat-with-lightning",
    // A free cost stays zero after positive deltas; this sentinel is consumed by
    // the query's max(0, ...) and is never put into serializable state.
    onQueryRetreatCost: ({ s, host, target }) =>
      host === target &&
      queryEffectiveEnergyUnits(s, target).some((u) => u.includes(Energy.Lightning))
        ? Number.NEGATIVE_INFINITY
        : 0,
  },
  {
    id: "std.loyal-prize-reduction",
    wouldKnockOut: ({ s, host, target, victim, byAttackDamage }) =>
      host === target &&
      byAttackDamage &&
      victim !== s.current &&
      board(s.players[victim]).some((h) => pokemon(s, h).name === "桃歹郎ex")
        ? { prizeDelta: -1 }
        : undefined,
  },
  {
    id: "std.crystal-scales",
    onQueryDamage: ({ s, seat, host, defender, user, step }) =>
      host === defender &&
      s.current !== seat &&
      step === "D6" &&
      pokemon(s, user).ruleTags?.includes("tera")
        ? { prevent: true }
        : undefined,
    onQueryAttackEffectProtection: ({ s, seat, host, target }) => {
      if (host !== target || seat === s.current) return false;
      const strike = s.progress.strike;
      const user = strike
        ? board(s.players[s.current]).find((h) => h.id === strike.user)
        : s.players[s.current].active;
      if (user) return !!pokemon(s, user).ruleTags?.includes("tera");
      const origin = s.stack[0]?.sourceCards[0];
      return !!origin && !!definition(s, origin).ruleTags?.includes("tera");
    },
  },
];
