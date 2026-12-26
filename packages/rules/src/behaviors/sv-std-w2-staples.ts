import {
  board,
  definition,
  pokemon,
  Energy,
  remainingHP,
  remainingPrizes,
  other,
  type CardDefinition,
  type CardScript,
  type SeatId,
  type ScriptState,
  type InPlayEntityRecord,
} from "@open-poke-dojo/engine";
import {
  makeRetaliationCountersScript,
  makeHandAttachEffectScript,
  makeLookTopPickScript,
  makeDiscardEnergyFromOpponentScript,
  makeDistinctDeckAttachScript,
  makeDiscardRecoveryScript,
} from "./sv-combinators.js";
import { basicType } from "./sv-energy-choice.js";
const pkm = (d: CardDefinition) => d.category === "pokemon";
const colored = (v: typeof Energy.Grass | typeof Energy.Psychic) => (d: CardDefinition) =>
  (d.category === "pokemon" && d.attribute === v) ||
  (d.category === "energy" && d.basic && !!d.provides?.includes(v));
type Check = NonNullable<CardScript["canExecuteEffect"]>;
const guard = (id: string, canExecuteEffect: Check): CardScript => ({
  id,
  canExecuteEffect,
  effectExecute: ({ ops, result }) => ops.flow.complete(result(0)),
});
const damaged = (s: ScriptState, h: InPlayEntityRecord) =>
  h.damageCounters > 0 && remainingHP(s, h) <= 30;
const hasEnergy = (h: InPlayEntityRecord) => h.attachments.some((a) => a.role.endsWith("energy"));
function drawn(
  id: string,
  when: Check,
  count: (s: ScriptState, seat: SeatId) => number,
): CardScript {
  return {
    id,
    canExecuteEffect: when,
    effectExecute: ({ s, seat, ops, result }) =>
      ops.flow.complete(result(ops.zones.draw(seat, count(s, seat)))),
  };
}
const lucky: CardScript = {
  id: "w2.student",
  effectExecute({ s, seat, ops, frame }) {
    const source = frame.sourceCards[0]!;
    const count = s.players[seat].discard.filter(
      (c) => c !== source && definition(s, c).name === definition(s, source).name,
    ).length;
    ops.flow.pushSubFrame([
      { kind: "search_deck", max: 1 + count, filter: "no_rule_pokemon", reveal: true },
      { kind: "shuffle_deck" },
    ]);
  },
};
const cath: CardScript = {
  id: "w2.bottom-one",
  canExecuteEffect: (s, seat, source) => s.players[seat].hand.some((c) => c !== source),
  effectPrompt: ({ seat, prompt }) =>
    prompt.selectCards({ seat, zone: "hand", max: 1, reason: "bottom_one" }),
  effectExecute({ ops, seat, answer, result }) {
    ops.flow.complete(
      result(
        ops.zones.move({
          seat,
          from: "hand",
          to: "deck",
          position: "bottom",
          cards: answer?.kind === "cards" ? answer.cards : [],
          reveal: "none",
        }),
      ),
    );
  },
};
const returnMons: CardScript = {
  id: "w2.return-pokemon",
  canExecuteEffect: (s, seat) => s.players[seat].hand.some((c) => pkm(definition(s, c))),
  effectPrompt: ({ s, seat, prompt }) =>
    prompt.selectCards({
      seat,
      zone: "hand",
      min: 0,
      max: 2,
      reason: "return_pokemon",
      filter: (c) => pkm(definition(s, c)),
    }),
  effectExecute({ ops, seat, answer, result }) {
    const cards = answer?.kind === "cards" ? answer.cards : [];
    const n = ops.zones.move({
      seat,
      from: "hand",
      to: "deck",
      cards,
      position: "bottom",
      reveal: "public",
    });
    ops.flow.complete(result(n));
  },
};
const matchReturned: CardScript = {
  id: "w2.match-returned",
  effectExecute({ ops, frame, result }) {
    const n = frame.locals[0]?.actualCount ?? 0;
    if (n)
      ops.flow.pushSubFrame([{ kind: "search_deck", max: n, filter: "pokemon", reveal: true }]);
    else ops.flow.complete(result(0));
  },
};
const healHost: CardScript = {
  id: "w2.heal-attached",
  validateParams: (p) => !!p && typeof p.host === "string" && Object.keys(p).length === 1,
  effectExecute({ s, ops, result, seat }, p) {
    const h = board(s.players[seat]).find((x) => x.id === p?.host);
    ops.flow.complete(result(h ? ops.board.heal({ seat, id: h.id }, 30) : 0));
  },
};
const moon: CardScript = {
  id: "w2.moonlit",
  canExecuteEffect: (s, seat) =>
    board(s.players[seat]).some((h) => h.damageCounters > 0) &&
    s.players[seat].hand.some((c) => basicType(s, c) === Energy.Psychic),
  effectPrompt: ({ s, seat, prompt }) =>
    prompt.selectCards({
      seat,
      zone: "hand",
      max: 1,
      reason: "discard_psychic",
      filter: (c) => basicType(s, c) === Energy.Psychic,
    }),
  effectExecute({ seat, s, ops, result, answer }) {
    if (answer?.kind !== "cards") throw Error("missing energy");
    ops.zones.move({ seat, from: "hand", to: "discard", cards: answer.cards, cost: true });
    const n = board(s.players[seat]).reduce(
      (v, h) => v + ops.board.heal({ seat, id: h.id }, 30),
      0,
    );
    ops.flow.complete(result(n));
  },
};
const bianca: CardScript = {
  id: "w2.bianca",
  canExecuteEffect: (s, seat) => board(s.players[seat]).some((h) => damaged(s, h)),
  effectPrompt: ({ s, seat, prompt }) =>
    prompt.selectEntities({ seat, reason: "heal", filter: (h) => damaged(s, h) }),
  effectExecute({ ops, result, seat, answer }) {
    ops.flow.complete(
      result(answer?.kind === "entity" ? ops.board.heal({ seat, id: answer.entity }) : 0),
    );
  },
};
const reserve: CardScript = {
  id: "w2.prism",
  onQueryProvidedEnergy: ({ s, host }) =>
    host && pokemon(s, host).basic
      ? [Object.values(Energy).filter((x) => x !== Energy.Colorless)]
      : undefined,
};
const ignition: CardScript = {
  id: "w2.ignition",
  onQueryProvidedEnergy: ({ s, host }) =>
    host && !pokemon(s, host).basic && pokemon(s, host).stage !== "vunion"
      ? Array.from({ length: 3 }, () => [Energy.Colorless])
      : undefined,
  onTurnEnd: ({ seat, s }) => (s.current === seat ? "discard" : undefined),
};
const group = (min: number, max: number, filter: (d: CardDefinition) => boolean) => ({
  min,
  max,
  filter,
});
const topPicks = [
  makeLookTopPickScript({
    id: "w2.bug",
    count: 7,
    groups: [group(0, 2, colored(Energy.Grass))],
    remainder: "deck_shuffle",
    reveal: true,
  }),
  makeLookTopPickScript({
    id: "w2.look-pokemon-trainer",
    count: 7,
    groups: [group(0, 1, pkm), group(0, 1, (d) => d.category === "trainer")],
    remainder: "deck_shuffle",
    reveal: true,
  }),
];
function secondGlassHost(s: ScriptState, seat: SeatId, h: InPlayEntityRecord) {
  return (
    s.players[seat].bench.some(
      (x) => x.id !== h.id && pokemon(s, x).attribute === Energy.Colorless,
    ) && s.players[seat].discard.some((c) => basicType(s, c) !== undefined)
  );
}
const glass: CardScript = {
  id: "w2.trumpet",
  canExecuteEffect: (s, seat) =>
    board(s.players[seat]).some((h) => pokemon(s, h).ruleTags?.includes("tera")) &&
    s.players[seat].bench.some((h) => pokemon(s, h).attribute === Energy.Colorless) &&
    s.players[seat].discard.some((c) => basicType(s, c) !== undefined),
  effectPrompt({ s, seat, frame, prompt }) {
    const data = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    if (!data || data.stage === "again")
      return prompt.choose({ values: [0, 1], reason: "attach_optional" });
    if (data.stage === "host")
      return prompt.selectEntities({
        seat,
        zone: "bench",
        reason: "attach",
        filter: (h) => h.id !== data.prev && pokemon(s, h).attribute === Energy.Colorless,
      });
    return prompt.selectCards({
      seat,
      zone: "discard",
      max: 1,
      reason: "basic_energy",
      filter: (c) => basicType(s, c) !== undefined,
    });
  },
  effectExecute({ s, seat, frame, ops, answer, result }) {
    const d = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    const attached = Number(Boolean(d?.prev));
    if (answer?.kind === "option") {
      if (!answer.option) return ops.flow.complete(result(attached));
      return ops.flow.setStepState({ ...d, stage: "host" });
    }
    if (answer?.kind === "entity")
      return ops.flow.setStepState({ ...d, stage: "card", host: answer.entity });
    const h = s.players[seat].bench.find((x) => x.id === d?.host);
    if (!h || answer?.kind !== "cards") throw Error("missing energy or bench host");
    const card = answer.cards[0]!;
    if (!ops.board.attach({ seat, id: h.id }, card, "discard"))
      return ops.flow.complete(result(attached, { blocked: true }));
    if (!attached && secondGlassHost(s, seat, h))
      return ops.flow.setStepState({ stage: "again", prev: h.id, paid: card });
    ops.flow.complete(result(attached + 1));
  },
  effectValidateStepState(s, f, d) {
    const hosts = s.players[f.controller].bench.filter(
      (h) => pokemon(s, h).attribute === Energy.Colorless,
    );
    const previous = hosts.find((h) => h.id === d.prev);
    if (
      d.prev !== undefined &&
      !previous?.attachments.some((a) => a.role === "basic_energy" && a.card === d.paid)
    )
      return false;
    const keys = Object.keys(d).length - (previous ? 2 : 0),
      rest = hosts.filter((h) => h !== previous);
    if (!rest.length || !s.players[f.controller].discard.some((c) => basicType(s, c) !== undefined))
      return false;
    return (
      (d.stage === "again" && !!previous && keys === 1) ||
      (d.stage === "host" && keys === 1) ||
      (d.stage === "card" && keys === 2 && rest.some((h) => h.id === d.host))
    );
  },
};
const poppy: CardScript = {
  id: "w2.poppy",
  canExecuteEffect: (s, seat) =>
    board(s.players[seat]).length > 1 && board(s.players[seat]).some(hasEnergy),
  effectPrompt({ s, seat, frame, prompt }) {
    const d = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    if (!d) return prompt.choose({ values: [0, 1], reason: "move_optional" });
    if (d.stage === "from")
      return prompt.selectEntities({ seat, reason: "transfer_from", filter: hasEnergy });
    const from = board(s.players[seat]).find((h) => h.id === d.from)!;
    if (d.stage === "energy")
      return prompt.selectAttachments({
        seat,
        host: from.id,
        min: 1,
        max: 2,
        reason: "transfer_energy",
        filter: (a) => a.role.endsWith("energy"),
      });
    return prompt.selectEntities({ seat, reason: "transfer_to", filter: (h) => h.id !== from.id });
  },
  effectExecute({ s, seat, frame, ops, answer, result }) {
    const d = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    if (answer?.kind === "option") {
      if (answer.option) return ops.flow.setStepState({ stage: "from" });
      return ops.flow.complete(result(0));
    }
    if (answer?.kind === "attachments")
      return ops.flow.setStepState({ stage: "to", from: answer.host, cards: answer.cards });
    if (answer?.kind !== "entity") throw Error("missing host");
    if (d?.stage === "from") return ops.flow.setStepState({ stage: "energy", from: answer.entity });
    const from = board(s.players[seat]).find((h) => h.id === d?.from)!;
    const selected = from.attachments.filter(
      (a) => Array.isArray(d?.cards) && d.cards.includes(a.card),
    );
    const n = selected.filter((a) =>
      ops.board.transfer({ seat, id: from.id }, { seat, id: answer.entity }, a.card),
    ).length;
    ops.flow.complete(result(n));
  },
  effectValidateStepState(s, f, d) {
    const list = board(s.players[f.controller]),
      keys = Object.keys(d).length;
    if (list.length < 2) return false;
    if (d.stage === "from") return keys === 1 && list.some(hasEnergy);
    const from = list.find((h) => h.id === d.from);
    if (!from || !hasEnergy(from)) return false;
    if (d.stage === "energy") return keys === 2;
    const cards = d.cards;
    return (
      d.stage === "to" &&
      keys === 3 &&
      Array.isArray(cards) &&
      cards.length >= 1 &&
      cards.length <= 2 &&
      new Set(cards).size === cards.length &&
      cards.every((c) => from.attachments.some((a) => a.card === c && a.role.endsWith("energy")))
    );
  },
};
export const waveTwoScripts: readonly CardScript[] = [
  ...topPicks,
  reserve,
  ignition,
  healHost,
  moon,
  bianca,
  cath,
  lucky,
  returnMons,
  matchReturned,
  makeDistinctDeckAttachScript({
    id: "w2.janine",
    attribute: Energy.Darkness,
    cap: 2,
    activeCondition: { kind: "poison" },
  }),
  glass,
  poppy,
  makeHandAttachEffectScript({
    id: "w2.medical",
    effect: (host) => [{ kind: "behavior", id: "w2.heal-attached", params: { host } }],
  }),
  makeHandAttachEffectScript({ id: "w2.enrich", effect: () => [{ kind: "draw_cards", count: 4 }] }),
  makeRetaliationCountersScript({ id: "w2.retaliate", counters: 2, activeOnly: true }),
  drawn(
    "w2.mc-bonus",
    () => true,
    (s, seat) => (remainingPrizes(s.players[other(seat)]) <= 3 ? 2 : 0),
  ),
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
  makeDiscardEnergyFromOpponentScript({ id: "w2.hammer", specialOnly: false }),
  makeDiscardEnergyFromOpponentScript({ id: "w2.enhanced", specialOnly: true }),
  guard("w2.require-rival-energy", (s, seat) => board(s.players[other(seat)]).some(hasEnergy)),
  makeDiscardRecoveryScript("w2.ash", pkm, 5, "deck"),
  makeDiscardRecoveryScript("w2.tulip", colored(Energy.Psychic), 4, "hand"),
  guard(
    "w2.roark",
    (s, seat) =>
      !!s.players[seat].deck.length ||
      s.players[seat].discard.some((c) => basicType(s, c) !== undefined),
  ),
  drawn(
    "w2.bench-draw",
    (s, seat) => s.players[other(seat)].bench.length > 0,
    (s, seat) => s.players[other(seat)].bench.length,
  ),
];
