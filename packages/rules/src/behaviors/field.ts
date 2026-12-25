import {
  attachmentUnits,
  board,
  other,
  pokemon,
  protectedTarget,
  queryEffectiveEnergyUnits,
  type BehaviorState,
  type CardBehavior,
  type InPlayEntityRecord,
  type ResolutionFrame,
  type SeatId,
} from "@open-poke-dojo/engine";

function providesPsychic(s: BehaviorState, host: InPlayEntityRecord) {
  return queryEffectiveEnergyUnits(s, host).some((unit) => unit.includes(5));
}

function psychicAttachments(s: BehaviorState, host: InPlayEntityRecord) {
  return host.attachments.flatMap((a, index) =>
    attachmentUnits(s, host, a).some((unit) => unit.includes(5)) ? [{ index, card: a.card }] : [],
  );
}

function storedHost(
  s: BehaviorState,
  frame: Readonly<ResolutionFrame>,
  data: Record<string, unknown>,
) {
  return board(s.players[frame.controller]).find((host) => host.id === data.hostId);
}

function hostAt(s: BehaviorState, seat: SeatId, ref: string) {
  return board(s.players[seat])[Number(ref.split("-").at(-1))]!;
}

export const healDiscardPsychicEnergy: CardBehavior = {
  id: "rules.heal-discard-psychic-energy",
  canExecuteEffect(s, seat) {
    return board(s.players[seat]).some((host) => providesPsychic(s, host));
  },
  effectPrompt({ s, seat, actor, generation, base, frame }) {
    const state = frame.stepState;
    if (state?.kind === "behavior") {
      const host = storedHost(s, frame, state.data);
      if (!host) throw Error("missing persisted psychic-energy host");
      const slot = board(s.players[seat]).findIndex((e) => e.id === host.id);
      const candidates = psychicAttachments(s, host).map(({ card, index }) => ({
        searchRef: ["attached", seat, generation, slot, index].join("-"),
        print: s.instances[card]!.printId,
        owner: seat,
        host: slot,
      }));
      return {
        ...base,
        kind: "select_cards",
        zone: "attachment",
        filterDesc: "discard_attached_energy",
        reason: "discard_attached_energy",
        min: 1,
        exact: 1,
        options: candidates.map((card) => card.searchRef),
        candidates,
      };
    }
    const options = board(s.players[seat]).flatMap((host, slot) =>
      providesPsychic(s, host) ? [[actor, generation, slot].join("-")] : [],
    );
    return options.length
      ? { ...base, kind: "select_target", targetSeat: seat, reason: "heal_discard_energy", options }
      : null;
  },
  effectExecute({ s, seat, m, answer, frame, result, prompt }) {
    if (!prompt) {
      m.complete(result(0));
      return;
    }
    if (answer?.kind === "select_target") {
      const host = hostAt(s, seat, answer.target);
      m.healEntity(seat, host.id, 80);
      const attachments = psychicAttachments(s, host);
      if (attachments.length === 1) {
        m.detachAttachment(seat, host.id, attachments[0]!.index);
        m.complete(result(1, { selectedTargets: [host.id] }));
      } else m.setStepState({ hostId: host.id });
      return;
    }
    const state = frame.stepState;
    if (answer?.kind !== "select_cards" || state?.kind !== "behavior")
      throw Error("psychic attachment selection required");
    const host = storedHost(s, frame, state.data);
    if (!host) throw Error("missing persisted psychic-energy host");
    const choice = Number(answer.cards[0]!.split("-").at(-1));
    m.detachAttachment(seat, host.id, choice);
    m.complete(result(1, { selectedTargets: [host.id] }));
  },
  effectValidateStepState(s, frame, data) {
    if (Object.keys(data).length !== 1 || typeof data.hostId !== "string") return false;
    const host = storedHost(s, frame, data);
    return !!host && psychicAttachments(s, host).length >= 2;
  },
};

export const shuffleSelfAndOpponentBench: CardBehavior = {
  id: "rules.shuffle-self-and-opponent-bench",
  effectPrompt({ s, seat, actor, generation, base }) {
    const rival = other(seat);
    const player = s.players[rival];
    const options = player.bench.map((_, slot) =>
      [actor, generation, slot + Number(!!player.active)].join("-"),
    );
    return options.length && s.players[seat].active
      ? { ...base, kind: "select_target", targetSeat: rival, reason: "shuffle_pokemon", options }
      : null;
  },
  effectExecute({ s, seat, m, answer, result, prompt }) {
    const active = s.players[seat].active;
    if (!prompt || !active) {
      m.complete(result(0));
      return;
    }
    if (answer?.kind !== "select_target") throw Error("opponent bench selection required");
    const rival = other(seat);
    const bench = hostAt(s, rival, answer.target);
    const blocked =
      protectedTarget(s, bench) ||
      (bench.protections?.preventAttackEffects ??
        pokemon(s, bench).protections?.preventAttackEffects ??
        false);
    m.removeEntity(seat, active.id, "deck");
    if (!blocked) m.removeEntity(rival, bench.id, "deck");
    m.complete(result(blocked ? 1 : 2, { blocked }));
  },
};
