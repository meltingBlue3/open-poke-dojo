import {
  board,
  isSourceHost,
  attachmentUnits,
  Energy,
  type CardScript,
} from "@open-poke-dojo/engine";

const handEnergy: CardScript = {
  id: "std.opposing-hand-energy-counters",
  didAttachFromHand({ seat, targetSeat, target, trigger }) {
    if (
      seat !== targetSeat &&
      target.attachments.some((a) => a.card === trigger.card && a.role.endsWith("energy"))
    )
      return { kind: "host_counters", count: 2, source: "ability" };
  },
};

const entryCounters: CardScript = {
  id: "std.entry-opposing-counters",
  didMoveToActive: () => ({
    kind: "effects",
    nodes: [
      {
        kind: "optional",
        nodes: [
          {
            kind: "allocate_damage_counters",
            zone: "board",
            total: 2,
            perTarget: 2,
            fixedPerTarget: true,
          },
        ],
      },
    ],
  }),
};

const gatherFire: CardScript = {
  id: "std.entry-gather-fire",
  didMoveToActive: ({ s, seat, host }) => {
    if (
      !board(s.players[seat]).some(
        (h) =>
          h !== host &&
          h.attachments.some((a) => attachmentUnits(s, h, a).some((u) => u.includes(Energy.Fire))),
      )
    )
      return;
    return {
      kind: "effects",
      nodes: [{ kind: "optional", nodes: [{ kind: "behavior", id: "std.entry-gather-fire" }] }],
    };
  },
  effectPrompt({ s, seat, prompt, frame }) {
    return prompt.selectAttachments({
      seat,
      min: 1,
      max: 60,
      reason: "transfer_energy",
      filter: (a, h) =>
        !isSourceHost(h, frame.sourceCards[0]) &&
        attachmentUnits(s, h, a).some((u) => u.includes(Energy.Fire)),
    });
  },
  effectExecute({ s, seat, ops, result, answer, frame }) {
    const p = board(s.players[seat]),
      to = p.find((h) => isSourceHost(h, frame.sourceCards[0]));
    let n = 0;
    if (to && answer?.kind === "attachments")
      for (const card of answer.cards) {
        const from = p.find((h) => h.attachments.some((a) => a.card === card));
        if (from && ops.board.transfer({ seat, id: from.id }, { seat, id: to.id }, card)) n++;
      }
    ops.flow.complete(result(n));
  },
};
export const boardEntryScripts: readonly CardScript[] = [handEnergy, entryCounters, gatherFire];
