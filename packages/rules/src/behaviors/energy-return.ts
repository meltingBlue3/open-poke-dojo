import { attachmentUnits, other, type CardScript } from "@open-poke-dojo/engine";

// Two units require either a single multi-unit card or two one-unit cards.
// Freeze the first choice until the whole payment is known.
function returnEnergy(id: string, amount: 1 | 2, rival = false): CardScript {
  return {
    id,
    effectPrompt({ s, seat, frame, prompt }) {
      const owner = rival ? other(seat) : seat,
        host = s.players[owner].active;
      if (!host) return null;
      const first = frame.stepState?.kind === "behavior" ? frame.stepState.data.first : undefined;
      const singles = host.attachments.filter(
        (a) => attachmentUnits(s, host, a).length === 1,
      ).length;
      const total = host.attachments.flatMap((a) => attachmentUnits(s, host, a)).length;
      return prompt.selectAttachments({
        seat: owner,
        host: host.id,
        reason: "return_attachment",
        filter: (a) => {
          const units = attachmentUnits(s, host, a).length;
          if (first) return a.card !== first && units === 1;
          return (
            (units >= Math.min(total, amount) && units > 0) ||
            (amount === 2 && units === 1 && singles >= 2)
          );
        },
      });
    },
    effectExecute({ s, seat, frame, ops, result, answer }) {
      const owner = rival ? other(seat) : seat,
        host = s.players[owner].active;
      if (!host || answer?.kind !== "attachments") return ops.flow.complete(result(0));
      const card = answer.cards[0]!,
        a = host.attachments.find((x) => x.card === card)!;
      const step = frame.stepState;
      const first =
        step?.kind === "behavior"
          ? host.attachments.find((x) => x.card === step.data.first)
          : undefined;
      if (
        !first &&
        amount === 2 &&
        attachmentUnits(s, host, a).length === 1 &&
        host.attachments.some((x) => x !== a && attachmentUnits(s, host, x).length === 1)
      )
        return ops.flow.setStepState({ first: card });
      const target = { seat: owner, id: host.id };
      const n = first ? ops.board.detach(target, first.card, "hand") : 0;
      ops.flow.complete(result(n + ops.board.detach(target, card, "hand")));
    },
    effectValidateStepState(s, f, d) {
      const h = s.players[f.controller].active;
      if (!h || amount !== 2 || Object.keys(d).length !== 1) return false;
      const singles = h.attachments.filter((a) => attachmentUnits(s, h, a).length === 1);
      return singles.length >= 2 && singles.some((a) => a.card === d.first);
    },
  };
}

const returnAll: CardScript = {
  id: "std.return-all-energy-bonus",
  effectPrompt: ({ prompt }) => prompt.choose({ reason: "move_optional", values: [0, 1] }),
  effectExecute({ s, seat, ops, result, answer }) {
    const h = s.players[seat].active;
    let n = 0;
    if (h && answer?.kind === "option" && answer.option)
      for (const a of h.attachments.filter((a) => a.role.endsWith("energy")))
        n += ops.board.detach({ seat, id: h.id }, a.card, "hand");
    ops.flow.complete(result(Number(n > 0)));
  },
};

export const energyReturnScripts: readonly CardScript[] = [
  returnEnergy("std.return-one-energy", 1),
  returnEnergy("std.return-two-energy", 2),
  returnEnergy("std.return-rival-energy", 1, true),
  returnAll,
];
