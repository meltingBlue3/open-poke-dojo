import type { CardScript } from "@open-poke-dojo/engine";

/** Count a complete two-coin group as one unit only when both adopted results are heads. */
export const twoHeadsBonusCount: CardScript = {
  id: "std.two-heads-bonus-count",
  effectExecute({ s, frame, ops, result }) {
    const previous = frame.nodes[frame.stepIndex - 1];
    const flips = s.progress.pendingCoin?.rounds.at(-1)?.flips;
    if (
      s.window !== "A4" ||
      previous?.kind !== "coins" ||
      previous.count !== 2 ||
      flips?.length !== 2
    )
      throw Error("expected adjacent two-coin pre-damage group");
    ops.flow.complete(result(Number(flips.every((flip) => flip.adopted))));
  },
};
