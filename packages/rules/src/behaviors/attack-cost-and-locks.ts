import {
  definition,
  Energy,
  hasRuleBox,
  other,
  pokemon,
  queryEffectiveEnergyUnits,
  type CardScript,
} from "@open-poke-dojo/engine";

const sealed: CardScript = {
  id: "std.discard-seal",
  passiveZones: ["discard"],
  canLeaveDiscard: ({ zone, card, candidate, to }) =>
    zone === "discard" && card === candidate && (to === "deck" || to === "hand")
      ? false
      : undefined,
};
export const locks: readonly CardScript[] = [
  sealed,
  {
    ...sealed,
    id: "std.neutral-center",
    onQueryDamage({ zone, s, step, user, defender }) {
      if (
        zone === "stadium" &&
        step === "D6" &&
        !hasRuleBox(pokemon(s, defender)) &&
        pokemon(s, user).ruleTags?.some((t) =>
          ["ex", "V", "VSTAR", "VMAX", "V-UNION"].includes(t),
        ) &&
        s.players[s.current].active !== defender &&
        !s.players[s.current].bench.includes(defender)
      )
        return { prevent: true };
    },
  },
  {
    id: "std.mycelium",
    canLeaveDiscard: ({ s, seat, actor, candidate, to, cause }) =>
      actor !== seat &&
      s.instances[candidate]!.owner === actor &&
      to === "hand" &&
      (cause === "trainer" || cause === "ability")
        ? false
        : undefined,
  },
  {
    id: "std.ace-canceler",
    onQueryHandPlay: ({ actor, seat, host, candidate }) =>
      actor !== seat &&
      host?.attachments.some((a) => a.role === "pokemon_tool") &&
      candidate.ruleTags?.includes("ace_spec")
        ? false
        : undefined,
  },
  {
    id: "std.crystal",
    onQueryAttackCost: ({ s, user, host }) =>
      host === user && pokemon(s, user).ruleTags?.includes("tera") ? { reduceAny: 1 } : undefined,
  },
  {
    id: "std.anti-plasma",
    onQueryAttackCost({ s, user, host, seat, move }) {
      if (
        user === host &&
        move.name === "三重冰霜" &&
        s.players[other(seat)].discard.some((id) => definition(s, id).name.includes("阿克罗玛"))
      )
        return [Energy.Colorless];
    },
  },
  {
    id: "std.dazzling-gaze",
    onQueryAttackCost({ s, seat, user, host, cost }) {
      if (host === s.players[seat].active && user === s.players[other(seat)].active)
        return [...cost, Energy.Colorless];
    },
  },
  {
    id: "std.psychic-ball",
    onQueryDamage({ s, user, defender, step }) {
      if (step === "D1")
        return {
          delta:
            30 *
            (queryEffectiveEnergyUnits(s, user).length +
              queryEffectiveEnergyUnits(s, defender).length),
        };
    },
  },
  {
    id: "std.miracle-kiss",
    wouldKnockOut: ({ seat, s, victim, target }) =>
      victim !== seat && target === s.players[victim].active
        ? { prizeDelta: 1, coinKey: "miracle-kiss" }
        : undefined,
  },
  {
    id: "std.ancient-assault",
    onQueryDamage({ s, seat, user, step }) {
      if (
        step === "D1" &&
        s.players[seat].previousAttacks?.some(
          (a) => a.user !== user.id && a.ruleTags.includes("ancient"),
        )
      )
        return { delta: 150 };
    },
  },
];
