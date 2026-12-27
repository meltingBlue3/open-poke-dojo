import {
  board,
  pokemon,
  definition,
  other,
  type CardScript,
  hasRuleBox,
  remainingPrizes,
  Energy,
  remainingHP,
} from "@open-poke-dojo/engine";
import { makeRetaliationCountersScript, makeDefenderCounterBonus } from "./combinators.js";

const curtain: CardScript = {
  id: "rules.shaymin-flower-curtain",
  onQueryDamage({ s, seat, step, defender }) {
    if (
      step === "D6" &&
      seat !== s.current &&
      s.players[seat].bench.includes(defender) &&
      !hasRuleBox(pokemon(s, defender))
    )
      return { prevent: true };
  },
};

const cape: CardScript = {
  id: "rules.luxurious-cape",
  onQueryMaxHp({ s, host, target }) {
    return host && host === target && !hasRuleBox(pokemon(s, host)) ? 100 : 0;
  },
  wouldKnockOut({ s, host, target, victim, byAttackDamage }) {
    if (
      host &&
      host === target &&
      victim !== s.current &&
      byAttackDamage &&
      !hasRuleBox(pokemon(s, host))
    )
      return { prizeDelta: 1 };
  },
};

export const combatPassiveScripts: readonly CardScript[] = [
  curtain,
  cape,
  {
    id: "std.counter-gain",
    // Apply after attack-cost increases, including an added Colorless on a typed attack.
    priority: 10,
    onQueryAttackCost({ s, seat, host, user, cost }) {
      if (
        host !== user ||
        remainingPrizes(s.players[seat]) <= remainingPrizes(s.players[other(seat)])
      )
        return;
      const index = cost.indexOf(Energy.Colorless);
      if (index >= 0) return cost.filter((_, i) => i !== index);
    },
  },
  {
    id: "std.gravity-gemstone",
    onQueryRetreatCost({ s, seat, host, target }) {
      return host === s.players[seat].active &&
        (target === host || target === s.players[other(seat)].active)
        ? 1
        : 0;
    },
  },
  {
    id: "rules.rescue-board",
    onQueryRetreatCost({ s, host, target }) {
      if (!host || host !== target) return 0;
      return remainingHP(s, host) <= 30 ? -99 : -1;
    },
  },
  {
    id: "rules.defiance-band",
    onQueryDamage({ s, seat, host, user, defender, step }) {
      const opponent = s.players[other(seat)];
      if (
        step === "D2" &&
        host === user &&
        defender === opponent.active &&
        remainingPrizes(s.players[seat]) > remainingPrizes(opponent)
      )
        return { delta: 30 };
    },
  },
  {
    id: "rules.pokemon-league-headquarters",
    onQueryAttackCost: ({ s, user, cost }) =>
      pokemon(s, user).basic ? [...cost, Energy.Colorless] : undefined,
  },
  {
    id: "std.primordial-root",
    onQueryAttackCost({ s, seat, user, cost, host }) {
      if (
        host === s.players[seat].active &&
        board(s.players[other(seat)]).includes(user) &&
        pokemon(s, user).basic
      )
        return [...cost, Energy.Colorless];
    },
  },
  {
    id: "std.cover-protection",
    onQueryAttackEffectProtection: ({ host, target }) => host === target,
  },
  {
    id: "std.rocket-energy-bonus",
    onQueryDamage({ zone, step, s, user }) {
      if (
        zone === "attack" &&
        step === "D1" &&
        user.attachments.some(
          (a) => a.role === "special_energy" && definition(s, a.card).name === "火箭队能量",
        )
      )
        return { delta: 60 };
    },
  },
  ...[10, 30, 40, 50].map(makeDefenderCounterBonus),
  makeRetaliationCountersScript({ id: "std.retaliate-three", counters: 3, activeOnly: true }),
  {
    id: "std.protect-next-attack-turn",
    effectExecute({ ops, result }) {
      ops.modifiers.lock("protection");
      ops.flow.complete(result(1));
    },
  },
  makeRetaliationCountersScript({ id: "w2.retaliate", counters: 2, activeOnly: true }),
  {
    id: "w2.mochi",
    onQueryDamage: ({ s, seat, user, host, defender, step }) =>
      step === "D2" &&
      host === user &&
      !!user.conditions.poison &&
      defender === s.players[other(seat)].active
        ? { delta: 40 }
        : undefined,
  },
  {
    id: "w3.briar-gate",
    canExecuteEffect: (s, seat) => remainingPrizes(s.players[other(seat)]) === 2,
    effectExecute({ ops, result }) {
      ops.modifiers.add({
        side: "self",
        modifier: {
          kind: "attack_damage_prize",
          scope: "seat",
          duration: "until_end_of_own_turn",
          value: 1,
          filter: { requireTrait: "tera", opponentActiveOnly: true },
        },
      });
      ops.flow.complete(result(1));
    },
  },
  {
    id: "w4.mist-energy",
    onQueryAttackEffectProtection: ({ host, target }) => host === target,
  },
  {
    id: "w4.legacy-energy",
    wouldKnockOut: ({ s, host, target, seat, victim, byAttackDamage }) =>
      host === target && byAttackDamage && seat === victim && seat !== s.current
        ? { prizeDelta: -1, oncePerMatch: true }
        : undefined,
  },
  {
    id: "w4.rocket-watchtower",
    onQuerySuppression: ({ s, target }) => pokemon(s, target).attribute === Energy.Colorless,
  },
];
