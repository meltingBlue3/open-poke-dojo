import { digest } from "../../state/evidence.js";
import { other, scriptId, type SeatId } from "../../domain/content.js";
import { ENGINE_VERSION, type CardInstanceId, type InPlayEntityId } from "../../domain/identity.js";
import { isSerializableJson } from "../../behaviors/types.js";
import { consume, initialRandom } from "../../random/index.js";
import {
  type MatchConfig,
  type Position,
  type PlayerState,
  clone,
  type PlayerPrompt,
  type StepJournal,
  type Window,
  type Decision,
} from "../../state/model.js";
import type { EffectNode, ResolutionFrame, StepResult } from "../../resolution/frame.js";
import { top } from "../../state/queries.js";
import { turnUsage } from "../../usage/index.js";
import { collectActiveScripts } from "../../behaviors/active.js";
import { readView } from "../../behaviors/view.js";
import { Unresolved, actor, boardAbilities } from "../../modifiers/rules.js";
import type { Task, CoinFlipGroup, CoinFlipRound } from "../../resolution/progress.js";
import { taskPrompt } from "../../choices/task.js";

export function manifest(c: MatchConfig) {
  return {
    contentDigest: digest([c.rules, c.content]),
    engineVersion: ENGINE_VERSION,
    cardSetVersion: c.content.version,
    rulesetVersion: c.rules.version,
    rngVersion: c.random.version,
    stateSchemaVersion: "6",
    protocolVersion: "1",
  };
}
export const instanceId = (seat: SeatId, i: number) => (seat + ":" + i) as CardInstanceId;
export function initial(config: MatchConfig): Position {
  const instances: Position["instances"] = {};
  function player(owner: SeatId): PlayerState {
    const deck = config.decks[owner].map((printId, i) => {
      const id = instanceId(owner, i);
      instances[id] = { id, owner, printId };
      return id;
    });
    return {
      deck,
      hand: [],
      discard: [],
      prizes: [],
      active: null,
      bench: [],
      personalTurns: 0,
      ...turnUsage(),
      vstarUsed: false,
      gxUsed: false,
      vunionAssembled: [],
      lostZone: [],
      deckEpoch: 0,
      mulliganBonusMax: 0,
      epoch: 0,
    };
  }
  return {
    progress: {
      activeSince: { A: 0, B: 0 },
      task: null,
      coinCount: 0,
      locks: {},
      delayed: [],
    },
    matchId: config.matchId,
    eventCursor: 0,
    historyDigest: digest(config),
    transitionSeq: 0,
    turnKnockouts: [],
    previousTurn: null,
    stats: { knockouts: 0, evolutions: 0 },
    nextConditionSeq: 0,
    config: clone(config),
    manifest: manifest(config),
    instances,
    players: { A: player("A"), B: player("B") },
    random: initialRandom(),
    window: "S0",
    turn: 0,
    current: "A",
    first: null,
    next: { type: "auto_continue" },
    generation: 0,
    observerPromptSeq: { A: 0, B: 0 },
    result: null,
    stadium: null,
    extraTurnQueue: [],
    modifiers: [],
    pendingOverflows: [],
    overflowFirst: null,
    triggers: [],
    stack: [],
    attackDamaged: [],
    staging: [],
    pendingPrizes: [],
    choiceHolder: "A",
    checkpointOrigin: "attack",
    observerVersions: { A: 0, B: 0, spectator: 0, public_replay: 0 },
    commitVersion: 0,
  };
}

function openPrompt(s: Position, actors: SeatId[], opened: number, prompts: () => PlayerPrompt[]) {
  for (const seat of actors) s.observerPromptSeq[seat]++;
  s.generation++;
  s.next = {
    type: "decision",
    group: { generation: s.generation, opened, prompts: prompts(), sealed: {} },
  };
}

/** A single speculative step. Never stored on a position or exposed to card hooks. */
export interface EngineTx {
  readonly s: Position;
  readonly journal: StepJournal;
  readonly directSource?: "ability" | "trainer";
}

export function emit(tx: EngineTx, event: StepJournal["events"][number]) {
  tx.s.eventCursor++;
  tx.journal.events.push(event);
}

/** Effects act for their frame's controller; the turn owner is never reassigned. */
export function effectSeat(tx: EngineTx) {
  return tx.s.stack.at(-1)?.controller ?? tx.s.current;
}

export function setWindow(tx: EngineTx, window: Window) {
  const s = tx.s;
  s.window = window;
  if (window === "C") {
    s.checkpointOrigin = "checkup";
    emit(tx, {
      type: "window",
      window,
      turn: s.turn,
      seat: null,
      previousSeat: s.current,
      nextSeat: s.extraTurnQueue[0] ?? other(s.current),
    });
  } else {
    if (window === "Z") s.checkpointOrigin = "end_turn";
    if (window === "A7") s.checkpointOrigin = "attack";
    emit(tx, { type: "window", window, turn: s.turn, seat: s.current });
  }
}

export function ask(tx: EngineTx, kind: Decision["kind"], actors: SeatId[]) {
  const s = tx.s;
  openPrompt(s, actors, kind === "order" ? 0 : s.commitVersion + 1, () =>
    actors.map((a) => {
      const prompt = taskPrompt(s, a, kind);
      if (!prompt) throw Error("missing task prompt");
      return prompt;
    }),
  );
}

export function answer(tx: EngineTx, seat: SeatId, d: Decision) {
  const s = tx.s;
  if (s.next.type !== "decision") throw Error("missing prompt");
  const g = s.next.group;
  g.sealed[seat] = clone(d);
  if (g.prompts.some((p) => !g.sealed[p.seat])) return null;
  s.next = { type: "auto_continue" };
  return g.sealed;
}

export function prompt(tx: EngineTx, prompt: PlayerPrompt) {
  const s = tx.s;
  s.stack.at(-1)!.actor = prompt.seat;
  openPrompt(s, [prompt.seat], s.commitVersion + 1, () => [prompt]);
}

export function pushFrame(
  tx: EngineTx,
  nodes: EffectNode[],
  sourceCards: CardInstanceId[],
  returnTarget: ResolutionFrame["returnTarget"],
  iterationTarget?: InPlayEntityId,
  remainingIterationTargets?: InPlayEntityId[],
  controllerOverride?: SeatId,
) {
  const s = tx.s,
    parent = s.stack.at(-1),
    rootActionId = parent?.rootActionId ?? "root-" + (s.commitVersion + 1),
    controller = controllerOverride ?? parent?.controller ?? s.current;
  s.stack.push({
    frameId: parent ? parent.frameId + "." + parent.stepIndex : rootActionId,
    rootActionId,
    parentFrameId: parent?.frameId ?? null,
    sourceCards,
    controller,
    actor: controller,
    window: s.window,
    nodes: clone(nodes),
    stepIndex: 0,
    locals: [],
    costCommitted: false,
    disposedSources: [],
    returnTarget,
    ...(iterationTarget ? { iterationTarget } : {}),
    ...(remainingIterationTargets ? { remainingIterationTargets } : {}),
  });
}

export function setBehaviorStepState(tx: EngineTx, data: Record<string, unknown>) {
  const f = tx.s.stack.at(-1),
    node = f?.nodes[f.stepIndex];
  if (
    !f ||
    node?.kind !== "behavior" ||
    !data ||
    typeof data !== "object" ||
    Array.isArray(data) ||
    !isSerializableJson(data)
  )
    throw Error("invalid behavior step state");
  f.stepState = { kind: "behavior", id: node.id, data: clone(data) };
}

export function popFrame(tx: EngineTx) {
  return tx.s.stack.pop()!;
}

export function expandStep(tx: EngineTx, nodes: EffectNode[]) {
  const f = tx.s.stack.at(-1)!;
  delete f.stepState;
  f.nodes.splice(f.stepIndex, 1, ...clone(nodes));
}

export function complete(tx: EngineTx, result: StepResult) {
  const f = tx.s.stack.at(-1)!;
  delete f.stepState;
  f.locals.push(result);
  f.stepIndex++;
  f.actor = f.controller;
}

export function roll(tx: EngineTx, purpose: string): boolean;
export function roll(tx: EngineTx, purpose: string, size: number): number[];
export function roll(tx: EngineTx, purpose: string, size?: number) {
  const s = tx.s;
  const { next, record } = consume(s.config.random, s.random, purpose, size);
  Object.assign(s.random, next);
  tx.journal.randomRecords.push(record);
  return record.result;
}

function resolveFlip(s: Position, purpose: string, value: boolean) {
  let replacement: boolean | undefined;
  for (const { source, script } of collectActiveScripts(s, "wouldFlipCoin")) {
    const next = script.wouldFlipCoin!(
      readView({ ...source, purpose, value: replacement ?? value }),
    );
    if (next !== undefined) replacement = next;
  }
  return replacement;
}

export function flip(tx: EngineTx, purpose: string, seat = effectSeat(tx)) {
  const s = tx.s;
  const designated = seat === s.current && s.window !== "C" ? s.progress.designated : undefined;
  if (designated !== undefined) delete s.progress.designated;
  const cursor = designated === undefined ? s.random.cursor : null;
  const raw = designated ?? roll(tx, purpose);
  const forced = forceTails(tx, seat),
    replacement = forced ? undefined : resolveFlip(s, purpose, raw),
    adopted = forced ? false : (replacement ?? raw);
  if (purpose === "trainer-check" || purpose === "confusion")
    emit(tx, {
      type: "coinDecision",
      purpose,
      cursor,
      forced,
      ...(replacement === undefined ? {} : { replacement }),
      adopted,
    });
  return adopted;
}

export function beginCoins(
  tx: EngineTx,
  n: Extract<EffectNode, { kind: "coins" }>,
  untilTails = false,
) {
  const g = tx.s.progress;
  g.pendingCoin = {
    source:
      tx.s.window.startsWith("A") && tx.s.window !== "A6"
        ? "attack"
        : tx.s.window === "C"
          ? "checkup"
          : "trainer",
    groupId: "group-" + g.coinCount++,
    count: n.count,
    ...(untilTails ? { untilTails: true } : {}),
    ...(n.offerAfter ? { offerAfter: n.offerAfter } : {}),
    rounds: [{ flips: [], invalidated: false }],
    activeRoundIndex: 0,
    ...(!["C", "A6"].includes(tx.s.window) &&
    (n.designated !== undefined || tx.s.progress.designated !== undefined)
      ? {
          designation: n.designated ?? tx.s.progress.designated!,
          designatedFirstHeads: n.designated ?? tx.s.progress.designated!,
        }
      : {}),
    ...(n.forced === undefined ? {} : { forcedOutcome: n.forced }),
  };
  tx.journal.coins.push(g.pendingCoin);
  if (tx.s.window !== "A6") delete g.designated;
}

export function coins(tx: EngineTx, reroll = false) {
  const s = tx.s,
    g = s.progress.pendingCoin!;
  const eligible =
    g.source === "attack" &&
    !s.progress.rerolled &&
    boardAbilities(s, s.current).some(
      (a) => a.script && s.behaviors?.get(scriptId(a.script))?.mayReroll,
    );
  if (reroll) {
    s.progress.rerolled = true;
    g.rounds[0]!.invalidated = true;
    g.rerollUsed = true;
    g.activeRoundIndex++;
    g.rounds.push({ flips: [], invalidated: false });
    if (s.config.rules.granular) {
      pause(tx, { kind: "coins" });
      return false;
    }
  }
  const round = g.rounds[g.activeRoundIndex]!;
  while (g.untilTails ? round.flips.at(-1)?.adopted !== false : round.flips.length < g.count) {
    if (round.flips.length >= 10000) throw new Unresolved("coin group did not terminate");
    appendGroupFlip(tx, g, round);
    if (!g.rerollPrompted && round.flips.length === g.offerAfter && eligible) break;
  }
  if (!g.rerollPrompted && eligible) {
    g.rerollPrompted = true;
    request(tx, { kind: "reroll" });
    return false;
  }
  const active = s.players[s.current].active;
  const source =
    s.stack.at(-1)?.sourceCards[0] ?? (g.source === "attack" && active ? top(active) : undefined);
  emit(tx, {
    type: "coinFlipped",
    seat: effectSeat(tx),
    flips: round.flips.map((f) => f.adopted),
    ...(source ? { source } : {}),
  });
  return true;
}

function appendGroupFlip(tx: EngineTx, g: CoinFlipGroup, round: CoinFlipRound) {
  const s = tx.s;
  const designated = g.designation !== undefined && !g.activeRoundIndex && !round.flips.length;
  const cursor = designated ? null : s.random.cursor,
    raw = designated ? null : roll(tx, "group:" + g.groupId);
  const forced = forceTails(tx);
  const value = g.forcedOutcome ?? raw ?? g.designation!;
  const purpose = s.window === "A2" ? "attack_coin_flip" : "group:" + g.groupId;
  const replacement = forced ? undefined : resolveFlip(s, purpose, value);
  round.flips.push({
    cursor,
    raw,
    adopted: forced ? false : (replacement ?? value),
    ...(replacement === undefined ? {} : { replacement }),
    ...(forced ? { forced: true } : {}),
  });
}

function forceTails(tx: EngineTx, seat = effectSeat(tx)) {
  const s = tx.s,
    t = s.progress.locks.tails;
  if (s.window === "C" || t?.seat !== seat || s.players[seat].personalTurns !== t.turn)
    return false;
  delete s.progress.locks.tails;
  return true;
}

export function pause(tx: EngineTx, task: Task) {
  tx.s.progress.task = task;
  tx.s.next = { type: "auto_continue" };
}

export function request(tx: EngineTx, task: Task) {
  tx.s.progress.task = task;
  if (task.kind === "rps") ask(tx, "rps", ["A", "B"]);
  else if (task.kind === "damage_target") ask(tx, "select_target", [tx.s.current]);
  else if (task.kind === "damage_response_order") ask(tx, "choose_order", [other(tx.s.current)]);
  else ask(tx, "resolve", [actor(tx.s, task)]);
}
