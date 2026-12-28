import {
  Energy,
  board,
  canAttachEnergy,
  definition,
  isSourceHost,
  other,
  pokemon,
  protectsFromAbility,
  queryEffectiveAbilities,
  queryEffectiveEnergyUnits,
  type CardScript,
  type ScriptState,
  type SeatId,
} from "@open-poke-dojo/engine";
import { multipleOfTen, parameters } from "./parameters.js";
import { basicType } from "./energy-filters.js";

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

const m719bBasicScripts: readonly CardScript[] = [optionalDiscardNamedToolReduction];

const discardGrass = (s: ScriptState, seat: SeatId) =>
  s.players[seat].discard.filter((c) => basicType(s, c) === Energy.Grass);
const tea: CardScript = {
  id: "std.discard-grass-counter-shuffle",
  effectPrompt: ({ s, seat, prompt }) =>
    discardGrass(s, seat).length
      ? prompt.selectEntities({ seat: other(seat), zone: "board", reason: "damage_target" })
      : null,
  effectExecute({ s, seat, ops, answer, result }) {
    const cards = discardGrass(s, seat);
    if (!cards.length) return ops.flow.complete(result(0));
    if (answer?.kind !== "entity") throw Error("missing counter recipient");
    const n = ops.board.dealEffectCounters(
      { seat: other(seat), id: answer.entity },
      cards.length * 2,
    );
    // "then" is conditional on an actual counter placement (official E-20 and card Q&A).
    if (n)
      ops.zones.move({
        seat,
        from: "discard",
        to: "deck",
        position: "shuffle",
        cards,
        reveal: "public",
      });
    ops.flow.complete(result(n, { selectedTargets: [answer.entity], selectedCards: cards }));
  },
};

function grasses(s: ScriptState, seat: SeatId) {
  return s.players[seat].hand.filter(
    (c) =>
      basicType(s, c) === Energy.Grass &&
      board(s.players[seat]).some((h) => canAttachEnergy(s, h, definition(s, c), "hand")),
  );
}
const grassHeal: CardScript = {
  id: "std.attach-hand-grass-heal",
  tactic: "attach_energy",
  canExecuteEffect: (s, seat) => grasses(s, seat).length > 0,
  effectPrompt({ s, seat, frame, prompt }) {
    const d = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    const pool = grasses(s, seat);
    if (!d)
      return prompt.selectCards({
        seat,
        zone: "hand",
        reason: "basic_energy",
        min: 1,
        max: 1,
        filter: (c) => pool.includes(c),
      });
    const card = pool.find((c) => c === d.card)!;
    return prompt.selectEntities({
      seat,
      reason: "attach_energy",
      filter: (h) => canAttachEnergy(s, h, definition(s, card), "hand"),
    });
  },
  effectExecute({ s, seat, frame, answer, ops, result }) {
    if (answer?.kind === "cards") return ops.flow.setStepState({ card: answer.cards[0] });
    if (answer?.kind !== "entity" || frame.stepState?.kind !== "behavior")
      throw Error("missing attachment choice");
    const picked = grasses(s, seat).find(
      (c) => frame.stepState?.kind === "behavior" && c === frame.stepState.data.card,
    )!;
    const target = { seat, id: answer.entity };
    const n = ops.board.attach(target, picked, "hand");
    if (n) ops.board.heal(target, 30);
    ops.flow.complete(result(n, { selectedTargets: [target.id] }));
  },
  effectValidateStepState: (s, f, d) =>
    Object.keys(d).length === 1 && grasses(s, f.controller).some((c) => c === d.card),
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
const m719bEvoScripts: readonly CardScript[] = [
  tea,
  grassHeal,
  knockoutBasic(false),
  knockoutBasic(true),
];

const family = new Set(["一对鼠", "一家鼠", "一家鼠ex"]);
const m719bMoreScripts: readonly CardScript[] = [
  {
    id: "std.family-damage-response",
    didTakeAttackDamage: ({ s, seat, host, target, damage }) =>
      damage > 0 && host === target && target === s.players[seat].active,
    effectExecute({ s, seat, frame, ops, result }) {
      const source = frame.sourceCards[0];
      const home = board(s.players[seat]);
      const host = home.find((h) => isSourceHost(h, source));
      const attacker = board(s.players[other(seat)]).find((h) => h.id === s.progress.strike?.user);
      // The reserved response can lose its Ability to an A5 effect (e.g. Shadow Stitching).
      const live =
        host &&
        queryEffectiveAbilities(s, host).some((a) => a.script === "std.family-damage-response");
      const n =
        live && attacker ? home.filter((h) => family.has(pokemon(s, h).name)).length * 3 : 0;
      ops.flow.complete(
        result(
          n && attacker
            ? ops.board.dealEffectCounters({ seat: other(seat), id: attacker.id }, n)
            : 0,
        ),
      );
    },
  },
  {
    id: "std.special-attached-max-hp",
    onQueryMaxHp: ({ host, target }) =>
      host === target && target.attachments.some((a) => a.role === "special_energy") ? 100 : 0,
  },
  {
    id: "std.played-supporter-bonus",
    onQueryDamage: ({ zone, step, s }) =>
      zone === "attack" && step === "D1" && s.players[s.current].supporterUsed
        ? { delta: 90 }
        : undefined,
  },
  {
    id: "std.stadium-poison",
    canExecuteEffect: (s) => !!s.stadium,
    effectExecute({ s, seat, ops, result }) {
      if (s.stadium) ops.board.applyCondition(other(seat), { kind: "poison" });
      ops.flow.complete(result(s.stadium ? 1 : 0));
    },
  },
  {
    id: "std.choose-self-counters",
    effectPrompt: ({ prompt }) =>
      prompt.choose({ reason: "counter_count", values: Array.from({ length: 13 }, (_, i) => i) }),
    effectExecute({ s, seat, answer, ops, result }) {
      const h = s.players[seat].active!;
      const n = answer?.kind === "option" ? answer.option : 0;
      ops.flow.complete(result(ops.board.dealEffectCounters({ seat, id: h.id }, n)));
    },
  },
  {
    id: "std.energized-team-effect-guard",
    onQueryAttackEffectProtection: ({ s, seat, target }) =>
      board(s.players[seat]).includes(target) &&
      target.attachments.some((a) => a.role === "basic_energy" || a.role === "special_energy"),
  },
  {
    id: "std.grass-energized-bench",
    onQueryDamage: ({ zone, step, s, seat }) =>
      zone === "attack" && step === "D1"
        ? {
            delta:
              40 *
              s.players[seat].bench.filter((h) =>
                queryEffectiveEnergyUnits(s, h).some((u) => u.includes(Energy.Grass)),
              ).length,
          }
        : undefined,
  },
  {
    id: "std.raise-rival-active-retreat",
    onQueryRetreatCost: ({ s, seat, target }) =>
      target === s.players[other(seat)].active && !protectsFromAbility(s, target, seat) ? 1 : 0,
  },
  {
    id: "std.recover-basic-grass",
    effectPrompt: ({ s, seat, prompt }) =>
      prompt.selectCards({
        seat,
        zone: "discard",
        reason: "recover_energy",
        min: 1,
        max: 1,
        filter: (c) => basicType(s, c) === Energy.Grass,
      }),
    effectExecute({ seat, answer, ops, result }) {
      const cards = answer?.kind === "cards" ? answer.cards : [];
      ops.flow.complete(
        result(ops.zones.move({ seat, from: "discard", to: "hand", cards, reveal: "public" })),
      );
    },
  },
];

export const m719bScripts: readonly CardScript[] = [
  ...m719bBasicScripts,
  ...m719bEvoScripts,
  ...m719bMoreScripts,
];
