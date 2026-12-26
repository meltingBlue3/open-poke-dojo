import {
  clone,
  commandKey,
  journal,
  observerKeys,
  projectStep,
  type EngineContext,
  type CachedObserverViews,
  type MatchHotState,
  type IdempotencyReceipt,
  type TransitionDelta,
} from "@open-poke-dojo/engine";

export interface EngineSession {
  context: EngineContext;
  views: CachedObserverViews;
  receipts: Map<string, IdempotencyReceipt>;
}

export function sessionFrom({
  context,
  views,
}: Pick<EngineSession, "context" | "views">): EngineSession {
  return { context, views: clone(views), receipts: new Map() };
}

// The owner is the room queue. Only merge committed deltas, never speculative projections.
// Keep private inspection events in that seat's timeline, even across reconnects.
function publishViews(session: EngineSession, views: CachedObserverViews) {
  for (const key of observerKeys) {
    const { events, eventTurns, signs, mulligans } = session.views[key];
    const next = views[key];
    events.push(...next.events);
    eventTurns.push(...next.eventTurns);
    signs.push(...next.signs);
    mulligans.push(...next.mulligans);
    session.views[key] = { ...next, events, eventTurns, signs, mulligans };
  }
}

export function acceptDelta(session: EngineSession, delta: TransitionDelta) {
  const receipt = delta.receipt!;
  session.receipts.set(commandKey(receipt.seat, receipt.commandId), receipt);
  publishViews(session, delta.views);
}

export function commandEvidence({ receipt, randomRecords }: TransitionDelta) {
  return { ...receipt, randomRecords };
}

// Host termination is not a rule input and emits no new rule events.
export function acceptTerminal(session: EngineSession, state: MatchHotState) {
  publishViews(session, projectStep({ ...state, ...session.context }, journal(), state.turn));
}
