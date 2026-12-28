import {
  Energy,
  attachmentUnits,
  pokemon,
  queryEffectiveRetreat,
  type AttachmentRecord,
  type CardInstanceId,
  type CardScript,
  type InPlayEntityRecord,
  type ScriptState,
} from "@open-poke-dojo/engine";
import { basicType } from "./energy-filters.js";

type Filter = (s: ScriptState, host: InPlayEntityRecord, card: AttachmentRecord) => boolean;
const basic: Filter = (_s, _host, a) => a.role === "basic_energy";
const provides =
  (type: typeof Energy.Water | typeof Energy.Lightning): Filter =>
  (s, h, a) =>
    a.role.endsWith("energy") && attachmentUnits(s, h, a).some((u) => u.includes(type));
const basicWater: Filter = (s, _h, a) =>
  a.role === "basic_energy" && basicType(s, a.card) === Energy.Water;
const qualifying = (s: ScriptState, h: InPlayEntityRecord, filter: Filter) =>
  h.attachments.filter((a) => filter(s, h, a));

// Source collection owns suppression and lethal opposing attack-damage attribution.
function inheritOne(id: string, activeOnly: boolean, filter: Filter): CardScript {
  return {
    id,
    onKnockoutEnergy: ({ s, seat, host, target }) =>
      host !== target &&
      (!activeOnly || s.players[seat].active === target) &&
      qualifying(s, target, filter).length > 0,
    effectPrompt({ s, seat, knockoutEnergy, prompt }) {
      const target = knockoutEnergy!.target;
      return prompt.selectAttachments({
        seat,
        host: target.id,
        reason: "move_energy",
        min: 0,
        max: 1,
        filter: (a) => filter(s, target, a),
      });
    },
    effectExecute({ seat, answer, knockoutEnergy, ops, result }) {
      const card = answer?.kind === "attachments" && answer.cards[0];
      const pair = knockoutEnergy!;
      const n =
        card && ops.board.transfer({ seat, id: pair.target.id }, { seat, id: pair.host.id }, card);
      ops.flow.complete(result(Number(!!n)));
    },
  };
}

const catchWater: CardScript = {
  id: "std.ko-return-basic-water",
  onKnockoutEnergy: ({ s, target }) =>
    pokemon(s, target).attribute === Energy.Water && qualifying(s, target, basicWater).length > 0,
  effectPrompt: ({ prompt }) => prompt.choose({ values: [0, 1], reason: "return_attachment" }),
  effectExecute({ s, seat, knockoutEnergy, ops, answer, result }) {
    const target = knockoutEnergy!.target;
    let count = 0;
    if (answer?.kind === "option" && answer.option === 1)
      for (const a of qualifying(s, target, basicWater))
        count += ops.board.detach({ seat, id: target.id }, a.card, "hand");
    ops.flow.complete(result(count));
  },
};

function inheritBench(id: string, split: boolean, filter: Filter): CardScript {
  const limit = split ? 3 : 2;
  return {
    id,
    onKnockoutEnergy: ({ s, seat, host, target }) =>
      host === target &&
      s.players[seat].active === target &&
      s.players[seat].bench.length > 0 &&
      (!split || queryEffectiveRetreat(s, target) === 4) &&
      qualifying(s, target, filter).length > 0,
    effectPrompt({ s, seat, prompt, frame, knockoutEnergy }) {
      if (frame.stepState)
        return prompt.selectEntities({ seat, zone: "bench", reason: "attach_energy" });
      const target = knockoutEnergy!.target;
      return prompt.selectAttachments({
        seat,
        host: target.id,
        reason: "transfer_energy",
        min: 0,
        max: limit,
        filter: (a) => filter(s, target, a),
      });
    },
    effectValidateStepState(s, f, data) {
      const target = s.players[f.controller].active;
      if (
        !target ||
        f.iterationTarget !== target.id ||
        f.remainingIterationTargets?.[0] !== target.id ||
        Object.keys(data).length !== 2 ||
        !s.players[f.controller].bench.length
      )
        return false;
      const { cards, moved } = data;
      if (
        !Array.isArray(cards) ||
        !cards.length ||
        typeof moved !== "number" ||
        !Number.isSafeInteger(moved) ||
        moved < 0 ||
        (!split && moved !== 0) ||
        moved + cards.length > limit ||
        new Set(cards).size !== cards.length
      )
        return false;
      return cards.every((c) => qualifying(s, target, filter).some((a) => a.card === c));
    },
    effectExecute({ seat, answer, frame, ops, knockoutEnergy, result }) {
      if (answer?.kind === "attachments" && answer.cards.length)
        return ops.flow.setStepState({ cards: answer.cards, moved: 0 });
      if (answer?.kind !== "entity" || frame.stepState?.kind !== "behavior")
        return ops.flow.complete(result(0));
      const { cards, moved } = frame.stepState.data;
      const list = cards as CardInstanceId[];
      const batch = split ? list.slice(0, 1) : list;
      const target = { seat, id: knockoutEnergy!.target.id },
        to = { seat, id: answer.entity };
      const count = Number(moved) + batch.filter((c) => ops.board.transfer(target, to, c)).length;
      if (split && list.length > 1)
        return ops.flow.setStepState({ cards: list.slice(1), moved: count });
      ops.flow.complete(result(count));
    },
  };
}

export const knockoutEnergyScripts: readonly CardScript[] = [
  inheritOne("std.ko-inherit-basic", true, basic),
  inheritOne("std.ko-inherit-lightning", false, provides(Energy.Lightning)),
  inheritBench("std.ko-split-basic", true, basic),
  inheritBench("std.ko-share-water", false, provides(Energy.Water)),
  catchWater,
];
