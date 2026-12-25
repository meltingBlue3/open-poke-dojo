import { digest, intent, stateDigest } from "../../state/evidence.js";
import { project } from "../../visibility/projector.js";
import { other, type SeatId } from "../../domain/content.js";
import { ENGINE_VERSION, type CardInstanceId, type InPlayEntityId } from "../../domain/identity.js";
import { isSerializableJson } from "../../behaviors/types.js";
import { coin } from "../../random/index.js";
import {
  canonical,
  clone,
  type MatchConfig,
  type MatchState,
  type Window,
  type AdvanceInput,
  type Decision,
  type PlayerState,
  type PlayerPrompt,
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
    stateSchemaVersion: "4",
    protocolVersion: "1",
  };
}
export const instanceId = (seat: SeatId, i: number) => (seat + ":" + i) as CardInstanceId;
export function initial(config: MatchConfig): MatchState {
  const instances: MatchState["instances"] = {};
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
      coins: [],
      rps: [],
      locks: {},
      delayed: [],
    },
    nextConditionSeq: 0,
    config: clone(config),
    manifest: manifest(config),
    instances,
    players: { A: player("A"), B: player("B") },
    random: { source: clone(config.random), cursor: 0, records: [] },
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
    events: [],
    commitVersion: 0,
    inputs: [],
    receipts: [],
  };
}

export abstract class MutationCore {
  constructor(readonly s: MatchState) {}

  /** Effects act for their frame's controller; the turn owner is never reassigned. */
  protected get effectSeat() {
    return this.s.stack.at(-1)?.controller ?? this.s.current;
  }

  window(window: Window) {
    const s = this.s;
    s.window = window;
    if (window === "C") {
      s.checkpointOrigin = "checkup";
      s.events.push({
        type: "window",
        window,
        turn: s.turn,
        seat: null,
        previousSeat: s.current,
        nextSeat: s.extraTurnQueue[0] ?? other(s.current),
      });
    } else {
      if (window === "A7") s.checkpointOrigin = "attack";
      s.events.push({ type: "window", window, turn: s.turn, seat: s.current });
    }
  }

  ask(kind: Decision["kind"], actors: SeatId[]) {
    for (const a of actors) this.s.observerPromptSeq[a]++;
    const s = this.s;
    s.generation++;
    s.next = {
      type: "decision",
      group: {
        generation: s.generation,
        opened: kind === "order" ? 0 : s.commitVersion + 1,
        prompts: actors.map((a) => promptFor(s, a, kind)),
        sealed: {},
      },
    };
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
    this.s.observerPromptSeq[prompt.seat]++;
    const s = this.s;
    s.stack.at(-1)!.actor = prompt.seat;
    s.generation++;
    s.next = {
      type: "decision",
      group: {
        generation: s.generation,
        opened: s.commitVersion + 1,
        prompts: [prompt],
        sealed: {},
      },
    };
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

  rawFlip(purpose: string) {
    this.s.random = coin(this.s.random, purpose);
    return this.s.random.records.at(-1)!.result === true;
  }

  flip(purpose: string) {
    const s = this.s;
    const designated = s.window !== "C" ? s.progress.designated : undefined;
    if (designated !== undefined) delete s.progress.designated;
    else s.random = coin(s.random, purpose);
    const raw = designated ?? s.random.records.at(-1)!.result === true;
    const forced = this.forced(),
      adopted = forced ? false : raw;
    if (purpose === "trainer-check" || purpose === "confusion")
      s.events.push({
        type: "coinDecision",
        purpose,
        cursor: designated === undefined ? s.random.records.at(-1)!.start : null,
        forced,
        adopted,
      });
    return adopted;
  }

  beginCoins(n: Extract<EffectNode, { kind: "coins" }>, untilTails = false) {
    const groups = this.s.progress.coins;
    groups.push({
      source:
        this.s.window.startsWith("A") && this.s.window !== "A6"
          ? "attack"
          : this.s.window === "C"
            ? "checkup"
            : "trainer",
      groupId: "group-" + groups.length,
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
    });
    if (this.s.window !== "A6") delete this.s.progress.designated;
  }

  coins(reroll = false) {
    const s = this.s,
      g = s.progress.coins.at(-1)!;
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
    s.events.push({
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
      raw = designated ? null : this.rawFlip("group:" + g.groupId);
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

  seal(input: AdvanceInput, before: MatchState) {
    const s = this.s;
    s.inputs.push(clone(input));
    s.commitVersion++;
    for (const key of ["A", "B", "spectator", "public_replay"] as const) {
      const observer =
        key === "A" || key === "B" ? { role: "player" as const, seat: key } : { role: key };
      if (canonical(project(before, observer)) !== canonical(project(s, observer)))
        s.observerVersions[key]++;
    }
    s.receipts.push({
      stateDigest: stateDigest(s),
      nextDigest: digest(s.next),
      seat: input.actorSeat,
      commandId: input.commandId,
      intent: intent(input),
      commitVersion: s.commitVersion,
      eventEnd: s.events.length,
      cursor: s.random.cursor,
    });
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
