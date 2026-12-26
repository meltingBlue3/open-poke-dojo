import { digest } from "../../state/evidence.js";
import { other, type SeatId } from "../../domain/content.js";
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
import { definition, board, top } from "../../state/queries.js";
import { promptFor } from "../../legality/queries.js";
import { turnUsage } from "../../usage/index.js";
import { field, actor } from "../../modifiers/rules.js";
import type { Task, CoinFlipGroup, CoinFlipRound } from "../../resolution/progress.js";

export function manifest(c: MatchConfig) {
  return {
    contentDigest: digest([c.rules, c.content]),
    engineVersion: ENGINE_VERSION,
    cardSetVersion: c.content.version,
    rulesetVersion: c.rules.version,
    rngVersion: c.random.version,
    stateSchemaVersion: "5",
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

export abstract class MutationCore {
  constructor(
    readonly s: Position,
    readonly journal: StepJournal,
  ) {}

  protected emit(event: StepJournal["events"][number]) {
    this.s.eventCursor++;
    this.journal.events.push(event);
  }

  /** Effects act for their frame's controller; the turn owner is never reassigned. */
  protected get effectSeat() {
    return this.s.stack.at(-1)?.controller ?? this.s.current;
  }

  window(window: Window) {
    const s = this.s;
    s.window = window;
    if (window === "C") {
      s.checkpointOrigin = "checkup";
      this.emit({
        type: "window",
        window,
        turn: s.turn,
        seat: null,
        previousSeat: s.current,
        nextSeat: s.extraTurnQueue[0] ?? other(s.current),
      });
    } else {
      if (window === "A7") s.checkpointOrigin = "attack";
      this.emit({ type: "window", window, turn: s.turn, seat: s.current });
    }
  }

  ask(kind: Decision["kind"], actors: SeatId[]) {
    const s = this.s;
    openPrompt(s, actors, kind === "order" ? 0 : s.commitVersion + 1, () =>
      actors.map((a) => promptFor(s, a, kind)),
    );
  }

  answer(seat: SeatId, d: Decision) {
    const s = this.s;
    if (s.next.type !== "decision") throw Error("missing prompt");
    const g = s.next.group;
    g.sealed[seat] = clone(d);
    if (g.prompts.some((p) => !g.sealed[p.seat])) return null;
    s.next = { type: "auto_continue" };
    return g.sealed;
  }

  prompt(prompt: PlayerPrompt) {
    const s = this.s;
    s.stack.at(-1)!.actor = prompt.seat;
    openPrompt(s, [prompt.seat], s.commitVersion + 1, () => [prompt]);
  }

  pushFrame(
    nodes: EffectNode[],
    sourceCards: CardInstanceId[],
    returnTarget: ResolutionFrame["returnTarget"],
    iterationTarget?: InPlayEntityId,
    remainingIterationTargets?: InPlayEntityId[],
    controllerOverride?: SeatId,
  ) {
    const s = this.s,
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

  setBehaviorStepState(data: Record<string, unknown>) {
    const f = this.s.stack.at(-1),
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

  popFrame() {
    return this.s.stack.pop()!;
  }

  expandStep(nodes: EffectNode[]) {
    const f = this.s.stack.at(-1)!;
    delete f.stepState;
    f.nodes.splice(f.stepIndex, 1, ...clone(nodes));
  }

  complete(result: StepResult) {
    const f = this.s.stack.at(-1)!;
    delete f.stepState;
    f.locals.push(result);
    f.stepIndex++;
    f.actor = f.controller;
  }

  protected roll(purpose: string): boolean;
  protected roll(purpose: string, size: number): number[];
  protected roll(purpose: string, size?: number) {
    const s = this.s;
    const { next, record } = consume(s.config.random, s.random, purpose, size);
    Object.assign(s.random, next);
    this.journal.randomRecords.push(record);
    return record.result;
  }

  flip(purpose: string) {
    const s = this.s;
    const designated = s.window !== "C" ? s.progress.designated : undefined;
    if (designated !== undefined) delete s.progress.designated;
    const cursor = designated === undefined ? s.random.cursor : null;
    const raw = designated ?? this.roll(purpose);
    const forced = this.forced(),
      adopted = forced ? false : raw;
    if (purpose === "trainer-check" || purpose === "confusion")
      this.emit({
        type: "coinDecision",
        purpose,
        cursor,
        forced,
        adopted,
      });
    return adopted;
  }

  beginCoins(n: Extract<EffectNode, { kind: "coins" }>, untilTails = false) {
    const g = this.s.progress;
    g.pendingCoin = {
      source:
        this.s.window.startsWith("A") && this.s.window !== "A6"
          ? "attack"
          : this.s.window === "C"
            ? "checkup"
            : "trainer",
      groupId: "group-" + g.coinCount++,
      count: n.count,
      ...(untilTails ? { untilTails: true } : {}),
      ...(n.offerAfter ? { offerAfter: n.offerAfter } : {}),
      rounds: [{ flips: [], invalidated: false }],
      activeRoundIndex: 0,
      ...(!["C", "A6"].includes(this.s.window) &&
      (n.designated !== undefined || this.s.progress.designated !== undefined)
        ? {
            designation: n.designated ?? this.s.progress.designated!,
            designatedFirstHeads: n.designated ?? this.s.progress.designated!,
          }
        : {}),
      ...(n.forced === undefined ? {} : { forcedOutcome: n.forced }),
    };
    this.journal.coins.push(g.pendingCoin);
    if (this.s.window !== "A6") delete g.designated;
  }

  coins(reroll = false) {
    const s = this.s,
      g = s.progress.pendingCoin!;
    const eligible = g.source === "attack" && !s.progress.rerolled && field(s, s.current, "reroll");
    if (reroll) {
      s.progress.rerolled = true;
      g.rounds[0]!.invalidated = true;
      g.rerollUsed = true;
      g.activeRoundIndex++;
      g.rounds.push({ flips: [], invalidated: false });
      if (s.config.rules.granular) {
        this.pause({ kind: "coins" });
        return false;
      }
    }
    const round = g.rounds[g.activeRoundIndex]!;
    while (g.untilTails ? round.flips.at(-1)?.adopted !== false : round.flips.length < g.count) {
      this.appendGroupFlip(g, round);
      if (!g.rerollPrompted && round.flips.length === g.offerAfter && eligible) break;
    }
    if (!g.rerollPrompted && eligible) {
      g.rerollPrompted = true;
      this.request({ kind: "reroll" });
      return false;
    }
    const active = s.players[s.current].active;
    const source =
      s.stack.at(-1)?.sourceCards[0] ?? (g.source === "attack" && active ? top(active) : undefined);
    this.emit({
      type: "coinFlipped",
      seat: this.effectSeat,
      flips: round.flips.map((f) => f.adopted),
      ...(source ? { source } : {}),
    });
    return true;
  }

  private appendGroupFlip(g: CoinFlipGroup, round: CoinFlipRound) {
    const s = this.s;
    const designated = g.designation !== undefined && !g.activeRoundIndex && !round.flips.length;
    const cursor = designated ? null : s.random.cursor,
      raw = designated ? null : this.roll("group:" + g.groupId);
    const forced = this.forced();
    round.flips.push({
      cursor,
      raw,
      adopted: forced ? false : (g.forcedOutcome ?? raw ?? g.designation!),
      ...(forced ? { forced: true } : {}),
    });
  }

  forced() {
    const s = this.s,
      t = s.progress.locks.tails;
    if (
      s.window === "C" ||
      t?.seat !== this.effectSeat ||
      s.players[this.effectSeat].personalTurns !== t.turn
    )
      return false;
    delete s.progress.locks.tails;
    return true;
  }

  pause(task: Task) {
    this.s.progress.task = task;
    this.s.next = { type: "auto_continue" };
  }

  request(task: Task) {
    this.s.progress.task = task;
    if (task.kind === "rps") this.ask("rps", ["A", "B"]);
    else if (task.kind === "damage_target") this.ask("select_target", [this.s.current]);
    else if (task.kind === "damage_response_order")
      this.ask("choose_order", [other(this.s.current)]);
    else this.ask("resolve", [actor(this.s, task)]);
  }

  protected isPokemonAbility() {
    const s = this.s;
    return (
      s.window === "M" &&
      !!s.stack
        .at(-1)
        ?.sourceCards.some(
          (card) =>
            definition(s, card).category === "pokemon" ||
            board(s.players[s.current]).some((e) =>
              e.attachments.some((a) => a.card === card && !!definition(s, card).grant),
            ),
        ) &&
      !s.progress.borrowed
    );
  }
}
