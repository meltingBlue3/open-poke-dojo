import type { CoinFlipGroup, CoinFlipRound, Task } from "../resolution/progress.js";
import { canonical, type MatchState } from "../state/model.js";

function validUntilTails(group: CoinFlipGroup, round: CoinFlipRound, partialReroll: boolean) {
  return (
    group.source === "attack" &&
    group.count === 1 &&
    group.offerAfter === undefined &&
    (partialReroll
      ? round.flips.length === 0
      : round.flips.length > 0 &&
        round.flips.at(-1)?.adopted === false &&
        round.flips.slice(0, -1).every((flip) => flip.adopted))
  );
}

function validRoundLength(
  group: CoinFlipGroup,
  round: CoinFlipRound,
  j: number,
  latest: boolean,
  task: Task | null,
) {
  const partialReroll = task?.kind === "coins" && j === 1 && latest;
  if (group.untilTails) return validUntilTails(group, round, partialReroll);
  return (
    round.flips.length === group.count ||
    (group.source === "checkup" &&
      task?.kind === "checkup" &&
      latest &&
      round.flips.length === task.flips.length) ||
    (group.rerollPrompted && j === 0 && round.flips.length === group.offerAfter) ||
    partialReroll
  );
}

function validFlip(
  random: Map<number, MatchState["random"]["records"][number]>,
  group: CoinFlipGroup,
  flip: CoinFlipRound["flips"][number],
  j: number,
  k: number,
  seen: Set<number>,
) {
  if (
    flip.adopted !==
    (flip.forced
      ? false
      : (flip.replacement ?? group.forcedOutcome ?? flip.raw ?? group.designation ?? true))
  )
    return false;
  if (group.designation !== undefined && !j && !k) return flip.raw === null && flip.cursor === null;
  if (flip.cursor === null || seen.has(flip.cursor)) return false;
  seen.add(flip.cursor);
  const x = random.get(flip.cursor);
  return (
    x &&
    x.result === flip.raw &&
    (group.source === "checkup"
      ? ["burn", "sleep"].includes(x.purpose)
      : x.purpose === "group:" + group.groupId)
  );
}

export function validCoinGroups(s: MatchState) {
  const { coins, task } = s.progress;
  const random = new Map(
    s.random.records.filter((x) => typeof x.result === "boolean").map((x) => [x.start, x]),
  );
  const seen = new Set<number>();
  if (
    s.progress.coinCount !== coins.length ||
    (s.progress.pendingCoin && canonical(s.progress.pendingCoin) !== canonical(coins.at(-1)))
  )
    return false;
  return coins.every(
    (group, i) =>
      group.groupId === "group-" + i &&
      group.rounds.length === group.activeRoundIndex + 1 &&
      group.rounds.length === (group.rerollUsed ? 2 : 1) &&
      group.rounds.every(
        (round, j) =>
          round.invalidated === (j !== group.activeRoundIndex) &&
          validRoundLength(group, round, j, i === coins.length - 1, task) &&
          round.flips.every((flip, k) => validFlip(random, group, flip, j, k, seen)),
      ),
  );
}
