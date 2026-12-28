import { parameters } from "./parameters.js";
import {
  board,
  hasRuleBox,
  isSelfKnockoutAbility,
  other,
  pokemon,
  remainingPrizes,
  queryEffectiveBenchLimit,
  Energy,
  type CardScript,
  type ScriptSource,
} from "@open-poke-dojo/engine";

const suppression: CardScript[] = [
  {
    id: "gas",
    onQuerySuppression: ({ seat, targetSeat }) => seat !== targetSeat,
    didEvolve({ s, host, seat, retainedPoison }) {
      if (host !== s.players[seat].active || !retainedPoison) return;
      return {
        kind: "effects",
        nodes: [{ kind: "optional", nodes: [{ kind: "behavior", id: "cure.poison" }] }],
      };
    },
  },
  { id: "basic_lock", onQuerySuppression: ({ s, target }) => pokemon(s, target).basic },
  {
    id: "opposing_basics",
    onQuerySuppression({ s, target, seat, targetSeat }) {
      const d = pokemon(s, target);
      return seat !== targetSeat && d.basic && !hasRuleBox(d);
    },
  },
  {
    id: "suppress_active",
    conflictsWith: ["gas", "basic_lock"],
    onQuerySuppression: ({ s, seat, target, targetSeat }) =>
      seat !== targetSeat && s.players[targetSeat].active === target,
  },
  {
    id: "suppress_box",
    onQuerySuppression({ s, target }) {
      const d = pokemon(s, target);
      return hasRuleBox(d) && !d.ruleTags?.includes("future");
    },
  },
  {
    id: "std.suppress-self-knockout",
    benchSuppression: true,
    onQuerySuppression: ({ s, slot }) => isSelfKnockoutAbility(slot, s.behaviors),
  },
  {
    id: "block_items_and_tools",
    onQueryActionLock: ({ s, host, seat, actor, action }) =>
      actor !== seat && s.players[seat].active === host && (action === "item" || action === "tool"),
  },
  {
    id: "stadium_lock",
    onQueryActionLock: ({ s, host, seat, actor, action }) =>
      actor !== seat && s.players[seat].active === host && action === "stadium",
  },
];
const own = ({ host }: ScriptSource, target: ScriptSource["host"]) =>
  host !== undefined && host === target;
const checkup: CardScript[] = [
  {
    id: "checkup_counters_on_abilities",
    onCheckupStep({ s, host, target, step, hasAbility }) {
      if (
        step === "counters" &&
        hasAbility &&
        host &&
        pokemon(s, host).name !== pokemon(s, target).name
      )
        return { counters: 1 };
    },
  },
  {
    id: "nightmare",
    onCheckupStep: (ctx) =>
      ctx.step === "followup" && own(ctx, ctx.target) ? { opponentCounters: 6 } : undefined,
  },
  {
    id: "sleep_heal",
    onCheckupStep: (ctx) =>
      ctx.step === "followup" && own(ctx, ctx.target) ? { healOnSleep: true } : undefined,
  },
  {
    id: "double_sleep",
    onCheckupStep: (ctx) =>
      ctx.step === "sleep" && own(ctx, ctx.target) ? { sleepCoins: 2 } : undefined,
  },
  {
    id: "burn_lock",
    onCheckupStep: (ctx) =>
      ctx.step === "burn" && ctx.seat !== ctx.targetSeat ? { blockBurnCure: true } : undefined,
  },
  {
    id: "stadium.forest",
    onCheckupStep: ({ step }) => (step === "sleep" ? { sleepCoins: 2 } : undefined),
  },
  {
    id: "stadium.burn",
    onCheckupStep: ({ step }) => (step === "burn" ? { blockBurnCure: true } : undefined),
  },
];
const energy: CardScript[] = [
  {
    id: "energy.jet",
    didAttachFromHand: ({ trigger }) =>
      trigger.targetSlot === "bench" ? { kind: "switch_host" } : undefined,
  },
  { id: "energy.aurora", onQueryHandCost: () => 1 },
  {
    id: "energy.capture",
    didAttachFromHand({ s, seat }) {
      const p = s.players[seat];
      if (!p.deck.length || p.bench.length >= queryEffectiveBenchLimit(s, seat)) return;
      return {
        kind: "effects",
        nodes: [{ kind: "search_deck", max: 1, filter: "bench_basic" }, { kind: "shuffle_deck" }],
      };
    },
  },
  {
    id: "energy.gift",
    didKnockOut({ s, seat, host, target, byAttackDamage }) {
      if (!byAttackDamage || seat === s.current || host !== target) return;
      return { draw: Math.max(0, 7 - s.players[seat].hand.length) };
    },
  },
  { id: "energy.recycle", wouldMoveZone: ({ host }) => (host ? "hand" : undefined) },
  {
    id: "energy.boomerang",
    didDetach: ({ s, host }) =>
      host && ["A3", "A4", "A5"].includes(s.window) && s.progress.strike?.user === host.id
        ? "reattach_after_attack"
        : undefined,
  },
  {
    id: "energy.reversal",
    onQueryProvidedEnergy({ s, seat, host }) {
      if (!host) return;
      const d = pokemon(s, host);
      if (
        !hasRuleBox(d) &&
        !d.basic &&
        d.stage !== "basic" &&
        remainingPrizes(s.players[seat]) > remainingPrizes(s.players[other(seat)])
      )
        return Array.from({ length: 3 }, () =>
          Object.values(Energy).filter((x) => x !== Energy.Colorless),
        );
    },
  },
];
function cure(id: string, poisonOnly: boolean): CardScript {
  return {
    id,
    effectExecute({ ops, seat, s, result }) {
      const host = s.players[seat].active;
      if (host) ops.board.clearConditions({ seat, id: host.id }, poisonOnly ? "poison" : undefined);
      ops.flow.complete(result(Number(!!host)));
    },
  };
}
const forms: CardScript[] = [
  {
    id: "poison_sac",
    preservesPoison: ({ s, seat, target }) => board(s.players[other(seat)]).includes(target),
  },
  cure("cure.conditions", false),
  cure("cure.poison", true),
  {
    id: "devolve",
    validateParams: parameters({
      destination: (v) => v === undefined || v === "hand" || v === "deck" || v === "discard",
    }),
    didEvolve({ s, seat, trigger }) {
      if (
        trigger.originZone !== "hand" ||
        s.window !== "M" ||
        !board(s.players[other(seat)]).some((e) => e.layers.length > 1)
      )
        return;
      return {
        kind: "effects",
        nodes: [{ kind: "optional", nodes: [{ kind: "behavior", id: "devolve" }] }],
      };
    },
    effectExecute({ s, seat, ops, result }, params) {
      const rival = other(seat),
        hosts = board(s.players[rival]).filter((e) => e.layers.length > 1);
      const to = params?.destination;
      const count = hosts.filter((e) =>
        ops.board.devolve(
          { seat: rival, id: e.id },
          to === "deck" || to === "discard" ? to : "hand",
        ),
      ).length;
      ops.flow.complete(result(count, { blocked: count < hosts.length }));
    },
  },
  {
    id: "search",
    manualEffect: ({ s, seat }) =>
      s.players[seat].deck.length
        ? [{ kind: "search_deck", max: 1 }, { kind: "shuffle_deck" }]
        : undefined,
  },
  {
    id: "heal",
    manualEffect: ({ host }) =>
      host?.damageCounters ? [{ kind: "heal", target: "source", amount: "all" }] : undefined,
  },
];
export const passiveScripts: readonly CardScript[] = [
  ...suppression,
  ...checkup,
  ...energy,
  ...forms,
  { id: "rule.prism", forTag: "prism_star", wouldMoveZone: () => "lost_zone" },
  { id: "stadium.lost", wouldMoveZone: ({ knockout }) => (knockout ? "lost_zone" : undefined) },
  { id: "stadium.replace", wouldEnterStadium: () => "discard" },
  { id: "stadium.festival" },
  { id: "tool.expire", onTurnEnd: ({ seat, s }) => (seat === s.current ? "discard" : undefined) },
  { id: "survive", wouldSurviveLethalHit: ({ target, host, full }) => full && host === target },
  {
    id: "tool.survive",
    wouldSurviveLethalHit: ({ target, host, full }) => full && host === target,
  },
  {
    id: "protect_bench_damage",
    onQueryDamage({ s, seat, defender, step }) {
      if (step === "D6" && seat !== s.current && s.players[seat].bench.includes(defender))
        return { prevent: true };
    },
  },
  { id: "repeat", canAttackAgain: () => true, repeatGrantedAttack: true },
  { id: "reroll", mayReroll: true },
  { id: "exempt" },
  { id: "other_exempt" },
  { id: "rps_block" },
];
