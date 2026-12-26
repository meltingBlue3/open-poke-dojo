import { attribute, parameters } from "./parameters.js";
import {
  board,
  canAttachEnergy,
  definition,
  Unresolved,
  type AttachmentRecord,
  type ScriptState,
  type ScriptParams,
  type CardScript,
  type SeatId,
} from "@open-poke-dojo/engine";

function movable(s: ScriptState, params?: ScriptParams) {
  return (a: AttachmentRecord) => {
    const d = definition(s, a.card);
    return (
      a.role === "basic_energy" &&
      d.category === "energy" &&
      d.basic &&
      (params?.attribute === undefined ||
        d.provides?.some((unit) => unit === params.attribute) === true)
    );
  };
}

function origin(s: ScriptState, seat: SeatId, params: ScriptParams | undefined, card: unknown) {
  const hosts = board(s.players[seat]);
  if (hosts.length < 2) return;
  return hosts.find((host) =>
    host.attachments.some((a) => a.card === card && movable(s, params)(a)),
  );
}

const transfer: CardScript = {
  id: "energy.transfer",
  validateParams: parameters({ attribute: (v) => v === undefined || attribute(v) }),
  tactic: "transfer_energy",
  canExecuteEffect(s, seat, _source, params) {
    const hosts = board(s.players[seat]);
    return hosts.length > 1 && hosts.some((host) => host.attachments.some(movable(s, params)));
  },
  effectPrompt({ s, seat, frame, prompt }, params) {
    const state = frame.stepState;
    if (state?.kind === "behavior") {
      const from = origin(s, seat, params, state.data.card);
      if (!from) throw new Unresolved("missing attached energy");
      return prompt.selectEntities({
        seat,
        reason: "energy_move_target",
        filter: (e) => e.id !== from.id,
      });
    }
    return board(s.players[seat]).length < 2
      ? null
      : prompt.selectAttachments({ seat, reason: "move_basic_energy", filter: movable(s, params) });
  },
  effectExecute({ s, seat, answer, frame, ops, result }, params) {
    const state = frame.stepState;
    if (answer?.kind === "attachments") return ops.flow.setStepState({ card: answer.cards[0]! });
    if (answer?.kind !== "entity" || state?.kind !== "behavior")
      return ops.flow.complete(result(0));
    const from = origin(s, seat, params, state.data.card);
    const energy = from?.attachments.find((a) => a.card === state.data.card);
    if (!from || !energy) throw new Unresolved("invalid transfer");
    const ok = ops.board.transfer({ seat, id: from.id }, { seat, id: answer.entity }, energy.card);
    ops.flow.complete(
      result(Number(ok), {
        selectedCards: [energy.card],
        selectedTargets: [from.id, answer.entity],
        blocked: !ok,
      }),
    );
  },
  effectValidateStepState(s, frame, data, params) {
    return Object.keys(data).length === 1 && !!origin(s, frame.controller, params, data.card);
  },
};

const prize: CardScript = {
  id: "prize.energy",
  effectProjectPromptMeta(_s, _f, kind) {
    if (kind === "option") return { kind: "prize", prizeAction: "discard" };
    if (kind === "entity") return { kind: "reason", reason: "attach_prize_energy" };
  },
  effectPrompt({ s, seat, frame, prompt }) {
    const state = frame.stepState;
    const prizes = s.players[seat].prizes;
    if (state?.kind === "behavior") {
      const card = prizes.find((x) => x.card === state.data.card)?.card;
      if (!card) throw new Unresolved("missing selected prize");
      return prompt.selectEntities({
        seat,
        reason: "burst_energy_target",
        filter: (host) => canAttachEnergy(s, host, definition(s, card), "discard"),
      });
    }
    return prompt.choose({
      reason: "discard_prize",
      values: prizes.filter((x) => x.card).map((x) => x.slot),
    });
  },
  effectExecute({ s, seat, frame, ops, answer, result }) {
    const player = s.players[seat],
      state = frame.stepState;
    if (answer?.kind === "option") {
      const card = ops.zones.revealPrize(answer.option);
      if (board(player).some((host) => canAttachEnergy(s, host, definition(s, card), "discard")))
        return ops.flow.setStepState({ card });
      ops.zones.move({ from: { prize: answer.option }, seat, to: "discard", cards: [card] });
    } else if (answer?.kind === "entity" && state?.kind === "behavior") {
      const slot = player.prizes.find((p) => p.card === state.data.card);
      if (
        !slot?.card ||
        !ops.board.attach({ seat, id: answer.entity }, slot.card, { prize: slot.slot })
      )
        throw new Unresolved("invalid prize energy attachment");
    }
    ops.flow.complete(result(1));
  },
  effectValidateStepState(s, frame, data) {
    const slot = s.players[frame.controller].prizes.find((p) => p.faceUp && p.card === data.card);
    return (
      Object.keys(data).length === 1 &&
      !!slot?.card &&
      definition(s, slot.card).category === "energy"
    );
  },
};
export const energyScripts: readonly CardScript[] = [transfer, prize];
