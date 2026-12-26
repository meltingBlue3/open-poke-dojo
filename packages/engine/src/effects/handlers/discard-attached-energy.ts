import { attachmentOps, flowOps } from "../operations.js";
import { attachmentUnits } from "../../modifiers/index.js";
import { board, isSourceHost } from "../../state/queries.js";
import { defineHandler, type EffectPromptContext, type NodeOf } from "./types.js";
import { cardPrompt } from "./shared.js";

function qualifying(
  { s, seat, frame, generation }: Pick<EffectPromptContext, "s" | "seat" | "frame" | "generation">,
  n: NodeOf<"discard_attached_energy">,
) {
  return board(s.players[seat]).flatMap((host, slot) => {
    if (n.target === "source" && !isSourceHost(host, frame.sourceCards[0])) return [];
    return host.attachments.flatMap((a, index) =>
      attachmentUnits(s, host, a).some((unit) => unit.includes(n.attribute))
        ? [
            {
              card: a.card,
              candidate: {
                searchRef: ["attached", seat, generation, slot, index].join("-"),
                print: s.instances[a.card]!.printId,
                owner: seat,
                host: slot,
              },
            },
          ]
        : [],
    );
  });
}

export const discardAttachedEnergy = defineHandler("discard_attached_energy", {
  prompt(ctx, n) {
    if (n.count === "all") return null;
    const candidates = qualifying(ctx, n).map((x) => x.candidate);
    if (!candidates.length) return null;
    return cardPrompt(
      ctx.base,
      "attachment",
      n.kind,
      candidates.map((c) => c.searchRef),
      { min: 0, max: candidates.length },
      { candidates, allowZero: true },
    );
  },
  execute({ s, tx, seat, frame, prompt, answer, result }, n) {
    const eligible = qualifying({ s, seat, frame, generation: prompt?.generation ?? 0 }, n);
    const selected = new Set(answer?.kind === "select_cards" ? answer.cards : []);
    const cards = eligible
      .filter((x) => n.count === "all" || selected.has(x.candidate.searchRef))
      .map((x) => x.card);
    // Determine effective providers and targets simultaneously, before removing any card.
    const p = s.players[seat];
    for (const host of board(p))
      for (let i = host.attachments.length - 1; i >= 0; i--)
        if (cards.includes(host.attachments[i]!.card)) attachmentOps.detach(tx, host, i);
    const discarded = cards.filter((id) => p.discard.includes(id));
    flowOps.complete(
      tx,
      result(discarded.length, {
        selectedCards: discarded,
        visibleChange: cards.length > 0,
        blocked: discarded.length < cards.length,
      }),
    );
  },
});
