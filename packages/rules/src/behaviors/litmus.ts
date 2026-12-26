import {
  board,
  other,
  pokemon,
  type CardScript,
  type InPlayEntityId,
  type InPlayEntityRecord,
  type ResolutionFrame,
  type ScriptState,
} from "@open-poke-dojo/engine";

function isGxOrUpperEx(s: ScriptState, host: InPlayEntityRecord | undefined) {
  if (!host) return false;
  const tags = pokemon(s, host).ruleTags;
  return !!tags && (tags.includes("GX") || tags.includes("EX"));
}

export const ampYouVeryMuch: CardScript = {
  id: "rules.amp-you-very-much",
  onQueryExtraPrizes: () => 1,
};

export const islandChallengeAmulet: CardScript = {
  id: "tool.island-challenge-amulet",
  onQueryMaxHp({ s, host, target }) {
    return host && host === target && isGxOrUpperEx(s, host) ? -100 : 0;
  },
  wouldKnockOut({ s, host, target, victim, byAttackDamage }) {
    if (host && host === target && byAttackDamage && victim !== s.current && isGxOrUpperEx(s, host))
      return { prizeDelta: -1 };
  },
};

function spoonStep(
  s: ScriptState,
  frame: Readonly<ResolutionFrame>,
  data: Record<string, unknown>,
) {
  const rivalBoard = board(s.players[other(frame.controller)]);
  const from =
    typeof data.fromId === "string" ? rivalBoard.find((e) => e.id === data.fromId) : undefined;
  const to = typeof data.toId === "string" ? rivalBoard.find((e) => e.id === data.toId) : undefined;
  return { rivalBoard, from, to };
}

export const painfulSpoons: CardScript = {
  id: "rules.painful-spoons",
  canExecuteEffect(s, seat) {
    const rival = board(s.players[other(seat)]);
    return rival.length >= 2 && rival.some((host) => host.damageCounters > 0);
  },
  effectPrompt({ s, seat, frame, prompt }) {
    const rivalSeat = other(seat);
    const state = frame.stepState;
    if (state?.kind !== "behavior")
      return prompt.selectEntities({
        seat: rivalSeat,
        zone: "board",
        reason: "move_counter_source",
        filter: (host) => host.damageCounters > 0,
      });
    const { from, to } = spoonStep(s, frame, state.data);
    if (!from) throw Error("missing painful-spoons source");
    if (!to)
      return prompt.selectEntities({
        seat: rivalSeat,
        zone: "board",
        reason: "move_counter_target",
        filter: (host) => host.id !== from.id,
      });
    const max = Math.min(2, from.damageCounters);
    return prompt.choose({
      reason: "counter_amount",
      targetSeat: rivalSeat,
      values: Array.from({ length: max }, (_, i) => i + 1),
    });
  },
  effectExecute({ s, seat, frame, ops, answer, result }) {
    const rivalSeat = other(seat);
    const state = frame.stepState;
    if (state?.kind !== "behavior") {
      if (answer?.kind !== "entity") return ops.flow.complete(result(0));
      return ops.flow.setStepState({ fromId: answer.entity });
    }
    const { from, to } = spoonStep(s, frame, state.data);
    if (!from) throw Error("missing painful-spoons source");
    if (!to) {
      if (answer?.kind !== "entity") throw Error("painful-spoons target required");
      if (from.damageCounters === 1) {
        const { blocked } = ops.board.moveCounters(
          { seat: rivalSeat, id: from.id },
          { seat: rivalSeat, id: answer.entity },
          1,
        );
        return ops.flow.complete(result(1, { blocked, selectedTargets: [from.id, answer.entity] }));
      }
      return ops.flow.setStepState({ fromId: from.id, toId: answer.entity });
    }
    if (answer?.kind !== "option") throw Error("painful-spoons counter amount required");
    const targets: [InPlayEntityId, InPlayEntityId] = [from.id, to.id];
    const { blocked } = ops.board.moveCounters(
      { seat: rivalSeat, id: from.id },
      { seat: rivalSeat, id: to.id },
      answer.option,
    );
    ops.flow.complete(result(answer.option, { blocked, selectedTargets: targets }));
  },
  effectProjectPromptMeta(s, frame) {
    if (frame.stepState?.kind !== "behavior") return;
    const { rivalBoard, from, to } = spoonStep(s, frame, frame.stepState.data);
    const transferFrom = from ? rivalBoard.indexOf(from) : -1;
    const transferTo = to ? rivalBoard.indexOf(to) : -1;
    if (transferFrom < 0 && transferTo < 0) return;
    return {
      kind: "transfer",
      ...(transferFrom >= 0 ? { transferFrom } : {}),
      ...(transferTo >= 0 ? { transferTo } : {}),
    };
  },
  effectValidateStepState(s, frame, data) {
    const keys = Object.keys(data);
    const { rivalBoard, from, to } = spoonStep(s, frame, data);
    if (rivalBoard.length < 2 || !from) return false;
    if (keys.length === 1 && keys[0] === "fromId") return from.damageCounters >= 1;
    return (
      keys.length === 2 &&
      keys.includes("fromId") &&
      keys.includes("toId") &&
      !!to &&
      to.id !== from.id &&
      from.damageCounters >= 2
    );
  },
};

export const litmusScripts: readonly CardScript[] = [
  ampYouVeryMuch,
  islandChallengeAmulet,
  painfulSpoons,
];
