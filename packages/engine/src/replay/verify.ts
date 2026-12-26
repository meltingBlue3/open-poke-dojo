import { start, advance } from "../core/engine.js";
import {
  type MatchState,
  clone,
  type EngineContext,
  type MatchHotState,
  type StepJournal,
  type AdvanceInput,
  type IdempotencyReceipt,
  type MatchConfig,
  hotState,
  canonical,
} from "../state/model.js";
import { checkAuditInvariants } from "../invariants/checks.js";
import {
  journal,
  type TransitionDelta,
  commandKey,
  projectStep,
  manifest as matchManifest,
} from "../effects/mutate.js";
import { BUILTIN_BEHAVIOR_SET } from "../behaviors/registry.js";
import type { CardBehaviorSet } from "../behaviors/types.js";
import type { ObserverRole } from "../domain/content.js";
import { project } from "../visibility/projector.js";

function contextOf(s: MatchState, behaviors = BUILTIN_BEHAVIOR_SET) {
  const { config, instances, manifest } = s;
  return { config, instances, manifest, behaviors };
}
export function readMatch(s: MatchState, o: ObserverRole, behaviors?: CardBehaviorSet) {
  if (o.role === "verifier") return { role: o.role, state: clone(s) };
  const position = { ...hotState(s), ...contextOf(s, behaviors) };
  return project(position, o, s.events, s.progress.rps);
}
export function auditSnapshot(
  ctx: EngineContext,
  hot: MatchHotState,
  log: StepJournal,
  inputs: AdvanceInput[] = [],
  receipts: IdempotencyReceipt[] = [],
): MatchState {
  const { config, manifest, instances } = ctx;
  return {
    ...hot,
    config,
    manifest,
    instances,
    events: log.events,
    inputs,
    receipts,
    random: { ...hot.random, records: log.randomRecords },
    progress: { ...hot.progress, coins: log.coins, rps: log.signs },
  };
}

export function createMatch(config: MatchConfig, behaviors?: CardBehaviorSet) {
  const r = start(config, behaviors);
  const log = r.status === "candidate" ? r : journal();
  const state = auditSnapshot(r.context, r.state, log);
  if (r.status !== "candidate")
    return { status: r.status, state, events: r.events, receipt: null, diagnostic: r.diagnostic };
  return { status: r.status, state, events: clone(r.events), receipt: null };
}

export function appendJournal(log: StepJournal, d: TransitionDelta) {
  log.events.push(...d.events);
  log.randomRecords.push(...d.randomRecords);
  log.signs.push(...d.signs);
  if (d.coins[0] && log.coins.at(-1)?.groupId === d.coins[0].groupId) log.coins.pop();
  log.coins.push(...d.coins);
}

function advanceOffline(s: MatchState, input: AdvanceInput, behaviors = BUILTIN_BEHAVIOR_SET) {
  const ctx = contextOf(s, behaviors);
  const hot = hotState(s);
  const receipts = new Map(s.receipts.map((r) => [commandKey(r.seat, r.commandId), r]));
  const views = projectStep({ ...ctx, ...hot }, journal(), s.turn);
  const d = advance(ctx, hot, input, { views, receipts });
  if (d.status !== "candidate") return { ...d, state: clone(s) };
  const log = {
    events: [...s.events],
    randomRecords: [...s.random.records],
    coins: [...s.progress.coins],
    signs: [...s.progress.rps],
  };
  appendJournal(log, d);
  // Offline callers may edit fixtures. Keep the returned archive independent of earlier snapshots.
  const archive = auditSnapshot(
    ctx,
    d.state,
    log,
    [...s.inputs, input],
    [...s.receipts, d.receipt!],
  );
  return { status: d.status, state: clone(archive), events: d.events, receipt: d.receipt };
}

// Offline callers keep complete evidence. Room transitions use the bounded overload.
type Offline = typeof advanceOffline;
export function advanceMatch(...args: Parameters<typeof advance>): ReturnType<typeof advance>;
export function advanceMatch(...args: Parameters<Offline>): ReturnType<Offline>;
export function advanceMatch(...args: Parameters<Offline> | Parameters<typeof advance>) {
  return args.length === 4 ? advance(...args) : advanceOffline(...args);
}

function mismatch(expected: MatchState, d: TransitionDelta, log: StepJournal) {
  const receipt = d.receipt;
  if (receipt) {
    const saved = expected.receipts[receipt.commitVersion - 1];
    if (!saved) return "receipt";
    for (const key of Object.keys(receipt) as (keyof typeof receipt)[])
      if (receipt[key] !== saved[key]) return "receipt." + key;
  }
  const matches = (values: unknown[], from: number, delta: unknown[]) =>
    canonical(delta) === canonical(values.slice(from, from + delta.length));
  if (!matches(expected.events, log.events.length, d.events)) return "events";
  if (!matches(expected.random.records, log.randomRecords.length, d.randomRecords))
    return "random.records";
}
export function replayMatch(
  config: MatchConfig,
  inputs: AdvanceInput[],
  expected?: MatchState,
  behaviors?: CardBehaviorSet,
) {
  let at = 0;
  const diverged = (field: string) => ({ status: "diverged" as const, at, field });
  try {
    const opening = start(config, behaviors);
    if (opening.status !== "candidate") {
      const { context, ...failure } = opening;
      const state = auditSnapshot(context, opening.state, journal());
      return { ...failure, state, at: 0, field: "admission" };
    }
    const { context } = opening,
      log = journal(),
      receipts = new Map<string, IdempotencyReceipt>();
    let d: TransitionDelta = opening;
    if (expected && canonical(expected.manifest) !== canonical(context.manifest))
      return diverged("manifest");
    if (expected && canonical(expected.config) !== canonical(config)) return diverged("config");
    for (;;) {
      const field = expected && mismatch(expected, d, log);
      if (field) return diverged(field);
      appendJournal(log, d);
      if (at === inputs.length) break;
      const input = inputs[at++]!;
      if (expected && canonical(input) !== canonical(expected.inputs[at - 1]))
        return diverged("input");
      const next = advance(context, d.state, input, { views: d.views, receipts });
      if (next.status !== "candidate") return diverged("authorization");
      receipts.set(commandKey(input.actorSeat, input.commandId), next.receipt!);
      d = next;
    }
    const state = auditSnapshot(context, d.state, log, clone(inputs), [...receipts.values()]);
    if (!expected) return { status: "insufficient_evidence" as const, state };
    if (expected.inputs.length > at) {
      at++;
      return diverged("input");
    }
    for (const field of Object.keys(state) as (keyof MatchState)[])
      if (canonical(state[field]) !== canonical(expected[field])) return diverged(field);
    if (canonical(state) !== canonical(expected)) return diverged("state");
    return { status: "verified" as const, state };
  } catch {
    const field = at ? "input_or_random_material" : "opening";
    return { status: "invalid_material" as const, at, field };
  }
}
export function restoreMatch(
  snapshot: MatchState,
  trustedConfig: MatchConfig,
  behaviors?: CardBehaviorSet,
) {
  try {
    if (
      trustedConfig &&
      canonical(snapshot.manifest) === canonical(matchManifest(trustedConfig)) &&
      canonical(trustedConfig) === canonical(snapshot.config)
    ) {
      const errors = checkAuditInvariants(snapshot, behaviors);
      if (errors.length) return { status: "invalid" as const, errors };
      const replay = replayMatch(trustedConfig, snapshot.inputs, snapshot, behaviors);
      if (replay.status === "verified") return { status: "restored" as const, state: replay.state };
      return { status: "invalid" as const, errors: [{ code: "I10", detail: "replay mismatch" }] };
    }
  } catch {
    /* Invalid external data never becomes authoritative. */
  }
  return { status: "invalid" as const, errors: [{ code: "I01", detail: "opening mismatch" }] };
}
