import {
  board,
  canAttachEnergy,
  definition,
  Energy,
  pokemon,
  type CardScript,
  type InPlayEntityRecord,
  type ScriptState,
  type SeatId,
} from "@open-poke-dojo/engine";
import { basicType } from "./energy-filters.js";

function waters(s: ScriptState, seat: SeatId) {
  return s.players[seat].hand.filter(
    (c) =>
      basicType(s, c) === Energy.Water &&
      board(s.players[seat]).some((h) => canAttachEnergy(s, h, definition(s, c), "hand")),
  );
}

export const attachWaterFromHand: CardScript = {
  id: "std.attach-hand-water",
  tactic: "attach_energy",
  canExecuteEffect: (s, seat) => waters(s, seat).length > 0,
  effectPrompt({ s, seat, frame, prompt }) {
    const choices = waters(s, seat);
    const state = frame.stepState;
    if (state?.kind !== "behavior")
      return prompt.selectCards({
        seat,
        zone: "hand",
        reason: "basic_energy",
        min: 1,
        max: 1,
        filter: (c) => choices.includes(c),
      });
    const card = choices.find((c) => c === state.data.card)!;
    return prompt.selectEntities({
      seat,
      reason: "attach",
      filter: (h) => canAttachEnergy(s, h, definition(s, card), "hand"),
    });
  },
  effectExecute({ s, seat, frame, answer, ops, result }) {
    if (answer?.kind === "cards") return ops.flow.setStepState({ card: answer.cards[0] });
    const state = frame.stepState;
    if (answer?.kind !== "entity" || state?.kind !== "behavior")
      throw Error("missing attachment choice");
    const card = waters(s, seat).find((c) => c === state.data.card)!;
    ops.flow.complete(result(ops.board.attach({ seat, id: answer.entity }, card, "hand")));
  },
  effectValidateStepState: (s, f, data) =>
    Object.keys(data).length === 1 && waters(s, f.controller).some((c) => c === data.card),
};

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

export const energyAttachHandScripts: readonly CardScript[] = [
  attachWaterFromHand,
  namedHandAttachment(true),
  namedHandAttachment(false),
  grassHeal,
];
