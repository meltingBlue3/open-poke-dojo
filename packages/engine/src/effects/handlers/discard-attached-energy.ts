import { attachmentOps, flowOps } from "../operations.js";
import { attachmentUnits } from "../../modifiers/index.js";
import { other } from "../../domain/content.js";
import { opponentEnergyIndices } from "../../choices/filters.js";
import { board, isSourceHost } from "../../state/queries.js";
import { defineHandler, type EffectPromptContext, type NodeOf } from "./types.js";
import { cardPrompt } from "./shared.js";

type Spec = NodeOf<"discard_attached_energy">;
type Context = Pick<EffectPromptContext, "s" | "seat" | "frame" | "generation">;
function qualifying({ s, seat, frame, generation }: Context, n: Spec) {
  const rival = n.target === "opponent_active";
  const owner = rival ? other(seat) : seat;
  const player = s.players[owner];
  const indices = rival ? opponentEnergyIndices(s, seat, n) : [];
  return board(player).flatMap((host, slot) => {
    if ((rival || n.target === "active") && host !== player.active) return [];
    if (n.target === "source" && !isSourceHost(host, frame.sourceCards[0])) return [];
    return host.attachments.flatMap((a, index) => {
      const units = attachmentUnits(s, host, a);
      if (n.target === "opponent_active") {
        if (!indices.includes(index)) return [];
      } else if (n.target === "active") {
        if (n.count === "all" ? !a.role.endsWith("energy") : !units.length) return [];
      } else if (!units.some((unit) => unit.includes(n.attribute))) return [];
      const searchRef = ["attached", seat, generation, slot, index].join("-");
      const candidate = {
        searchRef,
        print: s.instances[a.card]!.printId,
        owner,
        host: slot,
        ...(n.target === "active" ? { units: units.length } : {}),
      };
      return [{ host, index, card: a.card, candidate }];
    });
  });
}

function unitBounds(amounts: number[], count: number) {
  const requiredUnits = Math.min(
    count,
    amounts.reduce((a, b) => a + b, 0),
  );
  const sorted = amounts.sort((a, b) => b - a);
  let min = 0,
    sum = 0;
  while (sum < requiredUnits) sum += sorted[min++]!;
  return { min, max: Math.min(amounts.length, requiredUnits), requiredUnits };
}
export const discardAttachedEnergy = defineHandler("discard_attached_energy", {
  prompt(ctx, n) {
    if (n.count === "all") return null;
    const candidates = qualifying(ctx, n).map((x) => x.candidate);
    if (!candidates.length) return null;
    const options = candidates.map((c) => c.searchRef);
    if (n.target === "active") {
      const { min, max, requiredUnits } = unitBounds(
        candidates.map((c) => c.units!),
        n.count,
      );
      return cardPrompt(
        ctx.base,
        "attachment",
        "discard_energy_units",
        options,
        { min, max },
        { candidates, requiredUnits },
      );
    }
    if (n.target === "opponent_active")
      return cardPrompt(
        ctx.base,
        "attachment",
        "discard_opponent_energy",
        options,
        Math.min(n.count ?? 1, candidates.length),
        { candidates },
      );
    return cardPrompt(
      ctx.base,
      "attachment",
      n.kind,
      options,
      { min: 0, max: candidates.length },
      { candidates, allowZero: true },
    );
  },
  execute({ s, tx, seat, frame, prompt, answer, result }, n) {
    // Resolve eligibility simultaneously before detaching in reverse slot order.
    const eligible = qualifying({ s, seat, frame, generation: prompt?.generation ?? 0 }, n);
    const selected = new Set(answer?.kind === "select_cards" ? answer.cards : []);
    const moving = eligible.filter((x) => n.count === "all" || selected.has(x.candidate.searchRef));
    const to = n.target === "opponent_active" ? n.destination : undefined;
    const cards = moving.map((x) => x.card);
    // Preserve board order. Only reverse the attachment indices within each host.
    for (const group of Map.groupBy(moving, (x) => x.host).values())
      for (const { host, index } of group.reverse())
        attachmentOps.detach(tx, host, index, false, to);
    const actual =
      "attribute" in n ? cards.filter((id) => s.players[seat].discard.includes(id)) : cards;
    flowOps.complete(
      tx,
      result(actual.length, {
        selectedCards: actual,
        visibleChange: cards.length > 0,
        blocked: actual.length < cards.length,
      }),
    );
  },
});
