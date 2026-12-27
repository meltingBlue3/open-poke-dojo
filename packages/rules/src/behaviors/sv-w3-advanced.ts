import {
  board,
  canBenchBasic,
  definition,
  other,
  pokemon,
  queryEffectiveBenchLimit,
  type CardScript,
  type ScriptState,
  type SeatId,
  type RuleContext,
  type CardInstanceId,
  type InPlayEntityRecord,
} from "@open-poke-dojo/engine";

const isPkm = (s: ScriptState, c: CardInstanceId) => definition(s, c).category === "pokemon";
const isBasicPkm = (s: ScriptState, c: CardInstanceId) => canBenchBasic(definition(s, c));
const grabber: CardScript = {
  id: "w3.grabber",
  canExecuteEffect: (s, seat) => s.players[other(seat)].hand.length > 0,
  effectPrompt: ({ s, seat, prompt }) =>
    prompt.selectCards({
      seat: other(seat),
      zone: "hand",
      reason: "inspect_hand_bottom_pokemon",
      max: 1,
      confirmEmpty: true,
      revealAllToActor: true,
      filter: (c) => isPkm(s, c),
    }),
  effectExecute({ seat, ops, answer, result }) {
    const rival = other(seat);
    ops.zones.inspect(rival, "hand");
    const cards = answer?.kind === "cards" ? answer.cards : [];
    if (cards.length)
      ops.zones.move({ seat: rival, from: "hand", to: "deck", position: "bottom", cards });
    ops.flow.complete(result(cards.length));
  },
};
const pennyEligible = (s: ScriptState, seat: SeatId, h: InPlayEntityRecord) =>
  pokemon(s, h).basic && (h !== s.players[seat].active || s.players[seat].bench.length > 0);
const penny: CardScript = {
  id: "w3.penny",
  canExecuteEffect: (s, seat) => board(s.players[seat]).some((h) => pennyEligible(s, seat, h)),
  effectPrompt: ({ s, seat, prompt }) =>
    prompt.selectEntities({
      seat,
      reason: "return_basic",
      filter: (h) => pennyEligible(s, seat, h),
    }),
  effectExecute({ seat, ops, answer, result }) {
    if (answer?.kind !== "entity") throw Error("missing basic host");
    const r = ops.board.leavePlay({ seat, id: answer.entity }, "hand", true);
    ops.flow.complete(result(r.blocked ? 0 : 1, r));
  },
};
function damaged(s: ScriptState, seat: SeatId) {
  return board(s.players[seat]).filter((h) => h.damageCounters > 0);
}
const saguaro: CardScript = {
  id: "w3.saguaro",
  canExecuteEffect: (s, seat) => damaged(s, seat).length > 0,
  effectPrompt({ s, seat, frame, prompt }) {
    const x = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    const pool = damaged(s, seat);
    if (!x && pool.length > 1) return prompt.choose({ values: [1, 2], reason: "heal_count" });
    const count = x?.count === 2 ? 2 : 1;
    return prompt.selectGroup({
      seat,
      zone: "board",
      reason: "heal",
      count,
      filter: (h) => pool.includes(h),
    });
  },
  effectExecute({ seat, ops, answer, result }) {
    if (answer?.kind === "option") return ops.flow.setStepState({ count: answer.option });
    if (answer?.kind !== "entities") throw Error("missing heal targets");
    const n = answer.entities.reduce((sum, id) => sum + ops.board.heal({ seat, id }, 50), 0);
    ops.flow.complete(result(n));
  },
  effectValidateStepState: (s, f, d) =>
    Object.keys(d).length === 1 &&
    (d.count === 1 || d.count === 2) &&
    damaged(s, f.controller).length >= 2,
};
const specialHosts = (s: ScriptState, seat: SeatId) =>
  board(s.players[other(seat)]).filter((h) =>
    h.attachments.some((a) => a.role === "special_energy"),
  );
const giacomo: CardScript = {
  id: "w3.giacomo",
  canExecuteEffect: (s, seat) => specialHosts(s, seat).length > 0,
  effectPrompt({ s, seat, frame, prompt }) {
    const d = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    const chosen = Array.isArray(d?.cards) ? d.cards : [];
    const host = specialHosts(s, seat)[chosen.length];
    if (!host) return null;
    return prompt.selectAttachments({
      seat: other(seat),
      host: host.id,
      reason: "discard_special_energy",
      filter: (a) => a.role === "special_energy",
    });
  },
  effectExecute({ s, seat, frame, ops, answer, result }) {
    if (answer?.kind !== "attachments") throw Error("missing attachment");
    const d = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    const hosts = specialHosts(s, seat);
    const cards = [...(Array.isArray(d?.cards) ? d.cards : []), ...answer.cards];
    if (cards.length < hosts.length) return ops.flow.setStepState({ cards });
    let n = 0;
    for (const [i, h] of hosts.entries()) {
      const card = h.attachments.find((a) => a.role === "special_energy" && a.card === cards[i]);
      if (!card) throw Error("missing selected special energy");
      n += ops.board.detach({ seat: other(seat), id: h.id }, card.card);
    }
    ops.flow.complete(result(n));
  },
  effectValidateStepState(s, f, d) {
    const hosts = specialHosts(s, f.controller);
    const cards = d.cards;
    return (
      Object.keys(d).length === 1 &&
      Array.isArray(cards) &&
      cards.length > 0 &&
      cards.length < hosts.length &&
      cards.every((c, i) =>
        hosts[i]!.attachments.some((a) => a.role === "special_energy" && a.card === c),
      )
    );
  },
};
const isEnergy = (a: { role: string }) => a.role.endsWith("energy");
const benchEnergies = (s: ScriptState, seat: SeatId) =>
  s.players[seat].bench.flatMap((host) => host.attachments.filter(isEnergy));
const nPlan: CardScript = {
  id: "w3.n-plan",
  canExecuteEffect: (s, seat) => !!s.players[seat].active && benchEnergies(s, seat).length > 0,
  effectPrompt: ({ s, seat, prompt }) =>
    prompt.selectAttachments({
      seat,
      min: 1,
      max: 2,
      reason: "transfer_energy",
      filter: (a, h) => h !== s.players[seat].active && isEnergy(a),
    }),
  effectExecute({ s, seat, ops, answer, result }) {
    const active = s.players[seat].active;
    if (!active || answer?.kind !== "attachments") throw Error("missing energy choice");
    let n = 0;
    for (const card of answer.cards) {
      const h = s.players[seat].bench.find((x) => x.attachments.some((a) => a.card === card));
      if (!h) throw Error("missing source");
      if (ops.board.transfer({ seat, id: h.id }, { seat, id: active.id }, card)) n++;
    }
    ops.flow.complete(result(n));
  },
};
const topFive = (s: ScriptState, seat: SeatId) => s.players[seat].deck.slice(0, 5);
const list = (d: unknown, top: CardInstanceId[]) =>
  Array.isArray(d) ? top.filter((c) => d.includes(c)) : [];
function validOrder(raw: unknown, top: CardInstanceId[]) {
  return (
    Array.isArray(raw) && new Set(raw).size === raw.length && raw.every((c) => top.includes(c))
  );
}
function finishReorder(ctx: RuleContext, discarded: CardInstanceId[], ordered: CardInstanceId[]) {
  const { seat, ops, result } = ctx;
  if (discarded.length)
    ops.zones.move({ seat, from: "deck", to: "discard", cards: discarded, reveal: "public" });
  if (ordered.length)
    ops.zones.move({
      seat,
      from: "deck",
      to: "deck",
      position: "top",
      cards: ordered,
      reveal: "none",
    });
  ops.flow.complete(result(discarded.length + ordered.length));
}
const reorder: CardScript = {
  id: "w3.deck-reorder",
  canExecuteEffect: (s, seat) => s.players[seat].deck.length > 0,
  effectPrompt({ s, seat, frame, prompt }) {
    const d = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    const top = topFive(s, seat);
    const discarded = list(d?.discarded, top);
    const ordered = list(d?.ordered, top);
    const available = top.filter((c) => !discarded.includes(c) && !ordered.includes(c));
    return prompt.selectCards({
      seat,
      zone: "deck",
      min: d ? 1 : 0,
      max: d ? 1 : top.length,
      reason: d ? "choose_next_deck_top" : "discard_from_top",
      filter: (c) => available.includes(c),
    });
  },
  effectExecute(ctx) {
    const { s, seat, frame, ops, answer } = ctx;
    const d = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    const top = topFive(s, seat);
    const cards = answer?.kind === "cards" ? answer.cards : [];
    if (!d) {
      if (cards.length === top.length) return finishReorder(ctx, cards, []);
      return ops.flow.setStepState({ discarded: cards, ordered: [] });
    }
    const discarded = list(d.discarded, top);
    const ordered = [...(Array.isArray(d.ordered) ? d.ordered : []), ...cards];
    if (discarded.length + ordered.length < top.length)
      return ops.flow.setStepState({ discarded, ordered });
    const inOrder = ordered.map((c) => top.find((x) => x === c)!);
    finishReorder(ctx, discarded, inOrder);
  },
  effectValidateStepState(s, f, d) {
    const top = topFive(s, f.controller);
    const { discarded, ordered } = d;
    return (
      Object.keys(d).length === 2 &&
      validOrder(discarded, top) &&
      validOrder(ordered, top) &&
      Array.isArray(discarded) &&
      Array.isArray(ordered) &&
      !ordered.some((c) => discarded.includes(c)) &&
      discarded.length + ordered.length < top.length
    );
  },
};

const erika: CardScript = {
  id: "w3.erika",
  canExecuteEffect(s, seat) {
    const rival = other(seat);
    const p = s.players[rival];
    return p.hand.length > 0 && !!p.active && p.bench.length < queryEffectiveBenchLimit(s, rival);
  },
  effectPrompt: ({ s, seat, prompt }) =>
    prompt.selectCards({
      seat: other(seat),
      zone: "hand",
      reason: "inspect_hand_bench_basic",
      max: 1,
      confirmEmpty: true,
      revealAllToActor: true,
      filter: (c) => isBasicPkm(s, c),
    }),
  effectExecute({ seat, s, ops, answer, result }) {
    const rival = other(seat);
    const p = s.players[rival];
    const cards = answer?.kind === "cards" ? answer.cards : [];
    ops.zones.inspect(rival, "hand");
    if (!cards.length) return ops.flow.complete(result(0));
    ops.board.benchFromZone(rival, "hand", cards);
    const h = p.bench.find((x) => x.layers[0]?.card === cards[0]);
    if (!h) return ops.flow.complete(result(0));
    ops.board.switchActive({ seat: rival, id: h.id }, "active");
    ops.flow.complete(result(1));
  },
};

export const waveThreeAdvancedScripts: readonly CardScript[] = [
  grabber,
  penny,
  saguaro,
  giacomo,
  nPlan,
  reorder,
  erika,
];
