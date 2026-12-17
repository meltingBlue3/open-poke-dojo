import { digest, intent, stateDigest } from "../state/evidence.js";
import { project } from "../visibility/projector.js";
import { other, type SeatId } from "../domain/content.js";
import {
  ENGINE_VERSION,
  type CardInstanceId,
  type AttachmentId,
  type InPlayEntityId,
  type FormId,
} from "../domain/identity.js";
import { coin, shuffle } from "../random/index.js";
import {
  canonical,
  clone,
  type MatchConfig,
  type MatchState,
  type Window,
  type MatchResult,
  type AdvanceInput,
  type Decision,
  type PlayerState,
  type InPlayEntityRecord,
} from "../state/model.js";
import type { EffectNode, ResolutionFrame, StepResult } from "../resolution/frame.js";
import type { PlayerPrompt } from "../state/model.js";
import { definition, pokemon, board, handRefs, top, remainingHP } from "../state/queries.js";
import { promptFor } from "../legality/queries.js";
import type { DamageCalculationTrace } from "../damage/pipeline.js";
import type { VictoryFacts } from "../checkpoints/victory.js";
export function manifest(c: MatchConfig) {
  return {
    contentDigest: digest([c.rules, c.content]),
    engineVersion: ENGINE_VERSION,
    cardSetVersion: c.content.version,
    rulesetVersion: c.rules.version,
    rngVersion: c.random.version,
    stateSchemaVersion: "3",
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
      supporterUsed: false,
      lostZone: [],
      deckEpoch: 0,
      attached: false,
      retreated: false,
      mulliganBonusMax: 0,
      epoch: 0,
    };
  }
  return {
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
// Owns the private proposal copy. Lifecycle code schedules operations only.
export class Mutation {
  constructor(readonly s: MatchState) {}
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
        nextSeat: other(s.current),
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
  start() {
    this.window("S0");
    this.s.random = coin(this.s.random, "order");
    this.s.choiceHolder = this.s.random.records[0]!.result ? "A" : "B";
    this.s.events.push({ type: "choice", choiceHolder: this.s.choiceHolder });
    this.ask("order", [this.s.choiceHolder]);
  }
  pauseOpening() {
    this.s.next = { type: "auto_continue" };
  }
  order(first: SeatId) {
    this.s.first = first;
    this.s.current = first;
    this.s.events.push({ type: "order", first });
  }
  draw(seat: SeatId, source: "opening" | "bonus" | "T1" | "effect", count: number) {
    const p = this.s.players[seat];
    for (const card of p.deck.splice(0, count)) {
      p.hand.push(card);
      this.s.events.push({ type: "draw", seat, source, card });
    }
  }
  deal(seat: SeatId, mode: "initial" | "single" | "mutual") {
    const s = this.s,
      p = s.players[seat];
    if (mode !== "initial") {
      s.events.push({
        type: "mulligan",
        seat,
        mutual: mode === "mutual",
        prints: p.hand.map((id) => s.instances[id]!.printId),
      });
      if (mode === "single") s.players[other(seat)].mulliganBonusMax++;
    }
    const cards = [...p.hand, ...p.deck];
    s.random = shuffle(s.random, "shuffle-" + seat, cards.length);
    p.deck = (s.random.records.at(-1)!.result as number[]).map((i) => cards[i]!);
    p.hand = [];
    p.deckEpoch++;
    p.epoch++;
    this.draw(seat, "opening", 7);
  }
  place(seat: SeatId, bench: string[], active?: string) {
    const s = this.s,
      p = s.players[seat],
      refs = handRefs(s, seat),
      hand = p.hand;
    function entity(ref: string): InPlayEntityRecord {
      const card = hand[refs.indexOf(ref)]!;
      s.events.push({ type: "play", seat, card });
      return {
        id: ("entity:" + card) as InPlayEntityId,
        layers: [{ id: ("form:" + card) as FormId, card, role: "pokemon" }],
        attachments: [],
        damageCounters: 0,
        statuses: [],
      };
    }
    if (active) {
      p.active = entity(active);
      const cards = p.deck.splice(0, 6);
      s.events.push({ type: "prizesPlaced", seat, cards });
      p.prizes = cards.map((card, slot) => ({ card, slot }));
    }
    p.bench.push(...bench.map(entity));
    p.hand = hand.filter((_, i) => refs[i] !== active && !bench.includes(refs[i]!));
    p.epoch++;
  }
  turn(seat: SeatId) {
    const s = this.s,
      p = s.players[seat];
    s.current = seat;
    s.turn++;
    p.personalTurns++;
    p.attached = false;
    p.retreated = false;
    p.supporterUsed = false;
    this.window("T0");
  }
  main() {
    this.window("M");
    this.s.next = { type: "action", seat: this.s.current };
  }
  attach(ref: string, target: number) {
    const s = this.s,
      seat = s.current,
      p = s.players[seat],
      e = board(p)[target]!;
    const card = p.hand.splice(handRefs(s, seat).indexOf(ref), 1)[0]!;
    p.epoch++;
    p.attached = true;
    e.attachments.push({
      id: ("attachment:" + card) as AttachmentId,
      host: e.id,
      card,
      role: "basic_energy",
    });
    s.events.push({ type: "attach", seat, card });
  }
  retreat(bench: number, indices: number[]) {
    const s = this.s,
      seat = s.current,
      p = s.players[seat],
      active = p.active!;
    const discard = indices.map((i) => active.attachments[i]!.card);
    active.attachments = active.attachments.filter((_, i) => !indices.includes(i));
    p.discard.push(...discard);
    active.statuses = [];
    p.retreated = true;
    p.active = p.bench[bench]!;
    p.bench[bench] = active;
    s.events.push({ type: "retreat", seat, discard });
  }
  attack(attack: string) {
    this.s.events.push({ type: "attack", seat: this.s.current, attack });
  }
  damage(seat: SeatId, trace: DamageCalculationTrace) {
    const e = this.s.players[seat].active!;
    e.damageCounters += trace.D6 / 10;
    if (trace.D6 > 0) this.s.attackDamaged.push(e.id);
    else if (trace.input.prevented && trace.D5)
      this.s.events.push({ type: "effectBlocked", seat, target: e.id, count: trace.D5 / 10 });
    if (trace.D6)
      this.s.events.push({
        type: "damage",
        seat,
        target: e.id,
        trace,
        remaining: remainingHP(this.s, e),
      });
  }
  knockout(seat: SeatId, index?: number) {
    const s = this.s,
      p = s.players[seat],
      e = index === undefined ? p.active! : p.bench.splice(index, 1)[0]!;
    p.discard.push(...e.layers.map((l) => l.card), ...e.attachments.map((a) => a.card));
    if (index === undefined) p.active = null;
    const knockoutId = s.events.length;
    s.events.push({ type: "knockout", seat, card: top(e), knockoutId });
    s.pendingPrizes.push({ seat: other(seat), knockoutId });
  }
  effectCheckpoint() {
    this.s.checkpointOrigin = "effect";
  }
  capPrizes() {
    const s = this.s;
    const remaining = {
      A: s.players.A.prizes.filter((x) => x.card).length,
      B: s.players.B.prizes.filter((x) => x.card).length,
    };
    s.pendingPrizes = s.pendingPrizes.filter((due) => {
      if (remaining[due.seat] > 0) {
        remaining[due.seat]--;
        return true;
      }
      s.events.push({ type: "prizeCapped", ...due });
      return false;
    });
  }
  prize(seat: SeatId, slot: number) {
    const s = this.s,
      p = s.players[seat],
      item = p.prizes[slot]!,
      card = item.card!;
    item.card = null;
    const { knockoutId } = s.pendingPrizes.shift()!;
    s.staging.push({
      owner: seat,
      slot,
      card,
      purpose: "prize_h_window",
      frameId: null,
      disposal: "hand",
    });
    this.window("H");
    p.hand.push(s.staging.pop()!.card);
    s.events.push({ type: "prize", knockoutId, seat, slot, card });
  }
  promote(seat: SeatId, i: number) {
    const p = this.s.players[seat];
    p.active = p.bench.splice(i, 1)[0]!;
    this.s.events.push({ type: "promote", seat, card: top(p.active) });
  }
  victory(facts: VictoryFacts) {
    this.window("V");
    this.s.events.push({ type: "victory", facts });
  }
  end(result: MatchResult) {
    this.s.result = result;
    this.s.next = { type: "ended" };
    this.s.window = "ended";
    this.s.events.push({ type: "result", result });
  }
  finishDamage() {
    this.window("A6");
    this.s.events.push({ type: "attackDamageRecipients", targets: this.s.attackDamaged });
    this.s.attackDamaged = [];
    this.window("A7");
  }
  pushFrame(
    nodes: EffectNode[],
    sourceCards: CardInstanceId[],
    returnTarget: ResolutionFrame["returnTarget"],
    iterationTarget?: InPlayEntityId,
  ) {
    const s = this.s,
      parent = s.stack.at(-1),
      rootActionId = parent?.rootActionId ?? "root-" + (s.commitVersion + 1);
    s.stack.push({
      frameId: parent ? parent.frameId + "." + parent.stepIndex : rootActionId,
      rootActionId,
      parentFrameId: parent?.frameId ?? null,
      sourceCards,
      controller: s.current,
      actor: s.current,
      window: s.window,
      nodes: clone(nodes),
      stepIndex: 0,
      locals: [],
      costCommitted: false,
      disposedSources: [],
      returnTarget,
      ...(iterationTarget ? { iterationTarget } : {}),
    });
  }
  popFrame() {
    return this.s.stack.pop()!;
  }
  complete(result: StepResult) {
    const f = this.s.stack.at(-1)!;
    f.locals.push(result);
    f.stepIndex++;
    f.actor = f.controller;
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
  flip(purpose: string) {
    this.s.random = coin(this.s.random, purpose);
    return this.s.random.records.at(-1)!.result === true;
  }
  trainer(refs: string[]) {
    const s = this.s,
      seat = s.current,
      p = s.players[seat],
      hand = handRefs(s, seat);
    const cards = refs.map((r) => p.hand[hand.indexOf(r)]!),
      d = definition(s, cards[0]!);
    if (d.category !== "trainer") throw Error("invalid trainer");
    if (s.config.rules.trainerCheck && d.subtype === "item") {
      const passed = this.flip("trainer-check");
      s.events.push({ type: "trainerCheck", seat, passed });
      if (!passed) {
        p.hand = p.hand.filter((x) => !cards.includes(x));
        p.epoch++;
        p.discard.push(...cards);
        s.events.push({ type: "cardsDiscarded", seat, cards });
        return false;
      }
    }
    this.pushFrame(d.effect, cards, "M");
    // A cost prompt reserves the source in hand until payment commits.
    if (d.effect[0]?.kind !== "pay_discard_cost") this.stageTrainer();
    return true;
  }
  stageTrainer() {
    const s = this.s,
      seat = s.current,
      p = s.players[seat],
      cards = s.stack[0]!.sourceCards,
      d = definition(s, cards[0]!);
    if (d.category !== "trainer") throw Error("invalid source");
    p.hand = p.hand.filter((x) => !cards.includes(x));
    p.epoch++;
    for (const card of cards)
      s.staging.push({
        card,
        owner: seat,
        purpose: "in_use_trainer",
        frameId: s.stack[0]!.frameId,
        disposal: "discard",
      });
    if (d.subtype === "supporter") p.supporterUsed = true;
    s.events.push({ type: "trainerUsed", seat, cards });
  }
  dispose(destination: "discard" | "lost_zone") {
    const s = this.s,
      seat = s.current,
      p = s.players[seat],
      frame = s.stack[0]!;
    const cards = s.staging.filter((x) => x.frameId === frame.frameId).map((x) => x.card);
    s.staging = s.staging.filter((x) => x.frameId !== frame.frameId);
    for (const card of cards) frame.disposedSources.push({ card, destination });
    if (cards.length) {
      (destination === "discard" ? p.discard : p.lostZone).push(...cards);
      s.events.push({
        type: destination === "discard" ? "cardsDiscarded" : "cardsLost",
        seat,
        cards,
      });
    }
    return cards.length;
  }
  discard(cards: CardInstanceId[], cost = false) {
    const s = this.s,
      seat = s.current,
      p = s.players[seat];
    if (cost) for (const frame of s.stack) frame.costCommitted = true;
    if (!cards.length) return;
    p.hand = p.hand.filter((x) => !cards.includes(x));
    p.epoch++;
    p.discard.push(...cards);
    s.events.push({ type: "cardsDiscarded", seat, cards, fromHand: true });
  }
  reveal(cards: CardInstanceId[]) {
    if (cards.length) this.s.events.push({ type: "cardsRevealed", seat: this.s.current, cards });
  }
  take(cards: CardInstanceId[]) {
    const p = this.s.players[this.s.current];
    p.deck = p.deck.filter((id) => !cards.includes(id));
    p.hand.push(...cards);
  }
  shuffleDeck() {
    const s = this.s,
      seat = s.current,
      p = s.players[seat];
    s.random = shuffle(s.random, "shuffle-" + seat, p.deck.length);
    p.deck = (s.random.records.at(-1)!.result as number[]).map((i) => p.deck[i]!);
    p.epoch++;
    p.deckEpoch++;
    s.events.push({ type: "deckShuffled", seat });
  }
  swap(
    seat: SeatId,
    index: number,
    target: "active" | "bench",
    source: "attack" | "trainer" | "ability",
  ) {
    const s = this.s,
      p = s.players[seat],
      active = p.active!,
      bench = p.bench[index]!,
      e = target === "active" ? active : bench;
    const protection = { ...pokemon(s, e).protections, ...e.protections };
    if (
      protection.preventSwitch ||
      (source === "attack" && protection.preventAttackEffects) ||
      (source === "trainer" && protection.preventTrainerEffects)
    ) {
      s.events.push({ type: "effectBlocked", seat, target: e.id, count: 1 });
      return false;
    }
    active.statuses = [];
    p.bench[index] = active;
    p.active = bench;
    s.events.push({ type: "switched", seat });
    return true;
  }
  placeCounters(seat: SeatId, e: InPlayEntityRecord, count: number) {
    if (!count) return 0;
    const s = this.s,
      protection = { ...pokemon(s, e).protections, ...e.protections };
    if (s.window === "A5" ? protection.preventAttackEffects : protection.preventTrainerEffects) {
      s.events.push({ type: "effectBlocked", seat, target: e.id, count });
      return 0;
    }
    e.damageCounters += count;
    s.events.push({ type: "damageCountersPlaced", seat, target: e.id, count });
    return count;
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
}
