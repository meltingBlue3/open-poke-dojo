import {
  type StepJournal,
  type Position,
  type MatchHotState,
  type IdempotencyReceipt,
  type AdvanceInput,
  canonical,
} from "../state/model.js";
import { digest, intent, stateDigest } from "../state/evidence.js";
import {
  type CachedObserverViews,
  type ObserverView,
  observerKeys,
  project,
  roleFor,
} from "../visibility/projector.js";
import { FlowMutation } from "./l0/flow.js";
export { instanceId, manifest, initial } from "./l0/core.js";

export function journal(): StepJournal {
  return { events: [], randomRecords: [], coins: [], signs: [] };
}

// All rule mutations and their step-local evidence go through this entry point.
export class Mutation extends FlowMutation {
  constructor(s: Position, log = journal()) {
    if (s.progress.pendingCoin) log.coins.push(s.progress.pendingCoin);
    super(s, log);
  }
}

export interface TransitionDelta extends StepJournal {
  status: "candidate";
  state: MatchHotState;
  receipt: IdempotencyReceipt | null;
  views: CachedObserverViews;
}
export interface TransitionCache {
  readonly views: Readonly<CachedObserverViews>;
  readonly receipts: ReadonlyMap<string, IdempotencyReceipt>;
}
export const commandKey = (seat: AdvanceInput["actorSeat"], commandId: string) =>
  seat + ":" + commandId;

// Timelines are append-only. Only the new entries and current board can change visibility.
function boardView(v: ObserverView) {
  const { events: _e, eventTurns: _t, signs: _s, mulligans: _m, ...body } = v;
  return canonical(body);
}
export function projectStep(
  s: Position,
  log: StepJournal,
  fromTurn: number,
  previous?: Readonly<CachedObserverViews>,
) {
  const result = {} as CachedObserverViews;
  for (const key of observerKeys) {
    const v = project(s, roleFor(key), log.events, log.signs, fromTurn);
    const appended = v.events.length || v.signs.length || v.mulligans.length;
    if (previous && (appended || boardView(v) !== boardView(previous[key]))) v.observerVersion++;
    result[key] = v;
  }
  return result;
}
export function seal(
  m: Mutation,
  fromTurn: number,
  input?: AdvanceInput,
  previous?: Readonly<CachedObserverViews>,
): TransitionDelta {
  const { s, journal: log } = m;
  if (input) s.commitVersion++;
  const t = s.progress.task;
  if (t?.kind !== "reroll" && t?.kind !== "coins" && t?.kind !== "checkup")
    delete s.progress.pendingCoin;
  const views = projectStep(s, log, fromTurn, previous);
  for (const key of observerKeys) s.observerVersions[key] = views[key].observerVersion;
  const { config: _c, manifest: _m, instances: _i, behaviors: _b, ...state } = s;
  state.historyDigest = digest([s.historyDigest, log.events, input]);
  const receipt = input
    ? {
        stateDigest: stateDigest(state),
        nextDigest: digest(s.next),
        seat: input.actorSeat,
        commandId: input.commandId,
        intent: intent(input),
        commitVersion: s.commitVersion,
        eventEnd: s.eventCursor,
        cursor: s.random.cursor,
      }
    : null;
  return { status: "candidate", state, ...log, views, receipt };
}
