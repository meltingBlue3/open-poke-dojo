import {
  board,
  pokemon,
  definition,
  type CardInstanceId,
  type CardScript,
  type RuleContext,
  type ScriptState,
  type SeatId,
  Energy,
  type InPlayEntityRecord,
  canAttachEnergy,
} from "@open-poke-dojo/engine";
import { basicType, ancient, eligibleAncients } from "./energy-filters.js";

function state(s: ScriptState, seat: SeatId, data?: Record<string, unknown>) {
  const hosts = board(s.players[seat]).filter((h) => ancient(s, h));
  const first = hosts.find((h) => h.id === data?.first),
    second = hosts.find((h) => h.id === data?.second);
  const paid = first?.attachments.find((a) => a.role === "basic_energy" && a.card === data?.paid);
  return { first, second, paid };
}

function finish({ ops, seat, result }: RuleContext, n: number) {
  ops.zones.draw(seat, 3);
  ops.flow.complete(result(n));
}

const sada: CardScript = {
  id: "rules.sada-ancient-attach-draw",
  canExecuteEffect(s, seat) {
    return eligibleAncients(s, seat).length > 0;
  },
  effectPrompt({ s, seat, frame, prompt }) {
    const d = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    const { first, second } = state(s, seat, d);
    if (d?.stage === "optional")
      return prompt.choose({ values: [0, 1], reason: "optional_second_ancient" });
    if (!first || d?.stage === "select_second") {
      const hosts = eligibleAncients(s, seat, first?.id);
      return prompt.selectEntities({
        seat,
        reason: "ancient_host",
        filter: (h) => hosts.some((e) => e.id === h.id),
      });
    }
    const host = second ?? first;
    return prompt.selectCards({
      seat,
      zone: "discard",
      min: 1,
      max: 1,
      reason: "attach_energy",
      filter: (id) =>
        basicType(s, id) !== undefined && canAttachEnergy(s, host, definition(s, id), "discard"),
    });
  },
  effectExecute(ctx) {
    const { s, seat, frame, ops, answer } = ctx;
    const d = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
    const { first, second } = state(s, seat, d);
    if (answer?.kind === "entity") {
      if (!first) return ops.flow.setStepState({ stage: "energy_1", first: answer.entity });
      return ops.flow.setStepState({
        stage: "energy_2",
        first: first.id,
        paid: d?.paid,
        second: answer.entity,
      });
    }
    if (answer?.kind === "option") {
      if (!answer.option) return finish(ctx, 1);
      return ops.flow.setStepState({ ...d, stage: "select_second" });
    }
    const card = answer?.kind === "cards" ? answer.cards[0] : undefined;
    if (!first || !card || !ops.board.attach({ seat, id: (second ?? first).id }, card, "discard"))
      throw Error("invalid ancient attachment");
    if (!second && eligibleAncients(s, seat, first.id, card).length)
      return ops.flow.setStepState({ stage: "optional", first: first.id, paid: card });
    finish(ctx, second ? 2 : 1);
  },
  effectValidateStepState(s, f, d) {
    const seat = f.controller,
      { first, second, paid } = state(s, seat, d);
    const n = Object.keys(d).length;
    if (!first) return false;
    if (d.stage === "energy_1")
      return n === 2 && eligibleAncients(s, seat).some((h) => h.id === first.id);
    if (!paid) return false;
    const hosts = eligibleAncients(s, seat, first.id);
    if (d.stage === "optional" || d.stage === "select_second") return n === 3 && hosts.length > 0;
    return d.stage === "energy_2" && n === 4 && !!second && hosts.some((h) => h.id === second.id);
  },
};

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

export const energyAttachDiscardScripts: readonly CardScript[] = [sada, glass, ppUp];
