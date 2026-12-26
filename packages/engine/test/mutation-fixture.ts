import { initial as seed, createEngineTx } from "../src/effects/mutate.js";
import type { MatchConfig, MatchState } from "../src/state/model.js";
export { instanceId } from "../src/effects/mutate.js";

// Direct L0 probes retain an offline ledger and can bypass roster validation.
export function initial(config: MatchConfig): MatchState {
  const s = seed(config);
  return {
    ...s,
    events: [],
    inputs: [],
    receipts: [],
    random: { ...s.random, records: [] },
    progress: { ...s.progress, coins: [], rps: [] },
  };
}
export function fixtureTx(s: MatchState) {
  return createEngineTx(s, {
    events: s.events,
    randomRecords: s.random.records,
    coins: s.progress.coins,
    signs: s.progress.rps,
  });
}
