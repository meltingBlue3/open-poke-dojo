import { CheckupMutation } from "./checkup.js";
import { ensureResolved, Unresolved, protectedTarget, rewritten } from "../../modifiers/rules.js";
import { isHandCost, other, type SeatId } from "../../domain/content.js";
import type { CardInstanceId } from "../../domain/identity.js";
import { coin } from "../../random/index.js";
import { clone, type InPlayEntityRecord, type Action, type HandSign } from "../../state/model.js";
import type { EffectNode } from "../../resolution/frame.js";
import { definition, pokemon, board, handRefs, top } from "../../state/queries.js";
import { turnUsage } from "../../usage/index.js";
import { destination as replaceDiscard } from "../../triggers/replacement.js";
import { reaction, type Trigger } from "../../triggers/queue.js";
import { anchorModifier, protectsFromAbility } from "../../modifiers/index.js";
import { outcome, type Task } from "../../resolution/progress.js";

export class FlowMutation extends CheckupMutation {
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
    this.s.progress.activeSince[other(first)] = 1;
    this.s.first = first;
    this.s.current = first;
    this.s.events.push({ type: "order", first });
  }

  turn(seat: SeatId) {
    const s = this.s,
      p = s.players[seat];
    s.current = seat;
    s.turn++;
    p.personalTurns++;
    delete s.progress.supporter;
    delete s.progress.rerolled;
    delete s.progress.strike;
    Object.assign(p, turnUsage());
    delete p.stadiumUsed;
    delete s.progress.designated;
    ensureResolved(s);
    this.window("T0");
  }

  main() {
    if (this.s.pendingOverflows.length) throw Error("unresolved overflow");
    this.window("M");
    this.s.next = { type: "action", seat: this.s.current };
  }

  trainer(refs: string[], checked = false) {
    const s = this.s,
      seat = s.current,
      p = s.players[seat],
      hand = handRefs(s, seat);
    const cards = refs.map((r) => p.hand[hand.indexOf(r)]!),
      d = definition(s, cards[0]!);
    if (d.category !== "trainer") throw Error("invalid trainer");
    if (!checked && s.config.rules.trainerCheck && d.subtype === "item") {
      const passed = this.flip("trainer-check");
      s.events.push({ type: "trainerCheck", seat, passed });
      if (!passed) {
        p.hand = p.hand.filter((x) => !cards.includes(x));
        p.epoch++;
        this.send(cards);
        return false;
      }
    }
    const text = rewritten(s, seat, d);
    if (text.category !== "trainer") throw Error("trainer");
    this.pushFrame(text.effect, cards, "M");
    // A cost prompt reserves the source in hand until payment commits.
    if (!isHandCost(text.effect[0])) this.stageTrainer();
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
    if (d.subtype === "supporter") {
      p.supporterUsed = true;
      if (d.supporterKey) s.progress.supporter = d.supporterKey;
    }
    s.events.push({ type: "trainerUsed", seat, cards });
  }

  dispose(destination: "discard" | "lost_zone") {
    const s = this.s,
      frame = s.stack[0]!;
    const cards = s.staging.filter((x) => x.frameId === frame.frameId).map((x) => x.card);
    s.staging = s.staging.filter((x) => x.frameId !== frame.frameId);
    for (const card of cards)
      frame.disposedSources.push({
        card,
        destination:
          destination === "lost_zone" || replaceDiscard(s, card) === "lost_zone"
            ? "lost_zone"
            : "discard",
      });
    this.send(cards, undefined, false, destination === "lost_zone");
    return cards.length;
  }

  trainerAttempt(action: Action, passed?: boolean) {
    const s = this.s,
      seat = s.current,
      p = s.players[seat];
    if (passed === undefined) {
      passed = this.flip("trainer-check");
      if (s.config.rules.granular) {
        this.pause({ kind: "check", action, card: this.attemptCard(action), passed });
        return;
      }
    }
    s.events.push({ type: "trainerCheck", seat, passed });
    if (!passed) {
      this.send(p.hand.splice(p.hand.indexOf(this.attemptCard(action)), 1));
      p.epoch++;
      this.main();
      return;
    }
    if (action.kind === "trainer") this.trainer(action.cards, true);
    else if (action.kind === "stadium" || action.kind === "tool" || action.kind === "evolve")
      this.dynamic(action);
    else if (action.kind === "play") this.place(seat, [action.card]);
  }

  attemptCard(action: Action) {
    const s = this.s,
      ref =
        action.kind === "trainer"
          ? action.cards[0]!
          : action.kind === "evolve"
            ? action.candy!
            : "card" in action
              ? action.card
              : "";
    return s.players[s.current].hand[handRefs(s, s.current).indexOf(ref)]!;
  }

  effectCheckpoint() {
    this.s.checkpointOrigin = "effect";
  }

  override trigger(
    e: InPlayEntityRecord,
    card: CardInstanceId,
    type: Trigger["type"],
    originZone: Trigger["originZone"],
  ) {
    const s = this.s,
      p = s.players[this.effectSeat];
    const fact: Trigger = {
      type,
      originZone,
      card,
      entityId: e.id,
      formId: e.layers.at(-1)!.id,
      targetSlot: p.active === e ? "active" : "bench",
    };
    s.events.push(fact);
    s.triggers.push(fact);
    if (!this.deferTriggers) this.drain();
  }

  private deferTriggers = false;

  drain(limit = Infinity) {
    const s = this.s,
      p = s.players[this.effectSeat];
    while (s.triggers.length && limit-- > 0) {
      const t = s.triggers.shift()!,
        host = board(p).find((x) => x.id === t.entityId);
      if (!host) continue;
      const effect = reaction(s, host, t);
      if (
        effect === "switch" &&
        p.bench.indexOf(host) >= 0 &&
        p.active &&
        !p.active.protections?.preventSwitch &&
        !pokemon(s, p.active).protections?.preventSwitch
      )
        this.swap(this.effectSeat, p.bench.indexOf(host), "bench", "ability");
      if (
        effect === "devolve" &&
        board(s.players[other(this.effectSeat)]).some((x) => x.layers.length > 1)
      )
        this.pushFrame([{ kind: "optional", nodes: [{ kind: "devolve" }] }], [t.card], "M");
    }
  }

  modify(n: Extract<EffectNode, { kind: "modifier" }>) {
    const s = this.s,
      owner = this.effectSeat,
      seat = n.side === "self" ? owner : other(owner),
      frame = s.stack.at(-1)!;
    if (
      n.modifier.scope === "entity" &&
      seat !== owner &&
      this.isPokemonAbility() &&
      protectsFromAbility(s, s.players[seat].active!, owner)
    )
      return;
    if (s.window === "A5" && n.modifier.scope === "entity" && seat !== owner) {
      const e = s.players[seat].active!;
      if (
        protectedTarget(s, e) ||
        (e.protections?.preventAttackEffects ?? pokemon(s, e).protections?.preventAttackEffects)
      )
        return;
    }
    const id = frame.frameId + ":" + frame.stepIndex + ":" + s.modifiers.length;
    const sourceCardId = frame.sourceCards[0]!,
      source = board(s.players[owner]).find((e) => top(e) === sourceCardId);
    s.modifiers.push(
      anchorModifier(s, {
        ...clone(n.modifier),
        owner,
        id,
        ...(n.modifier.scope === "global" ? {} : { seat }),
        sourceCardId,
        ...(source ? { sourceEntityId: source.id } : {}),
        ...(n.modifier.scope === "entity" ? { target: s.players[seat].active!.id } : {}),
        attackApplied: s.window === "A5",
      }),
    );
  }

  expire() {
    const s = this.s;
    s.modifiers = s.modifiers.filter(
      (m) => m.expires?.seat !== s.current || m.expires.turn > s.players[s.current].personalTurns,
    );
  }

  queueExtra() {
    this.s.extraTurnQueue.push(this.effectSeat);
  }

  nextTurn() {
    return this.s.extraTurnQueue.shift() ?? other(this.s.current);
  }

  copyAttack(source: CardInstanceId, slot: string) {
    this.s.progress.strike!.copied = { source, slot };
    this.s.events.push({ type: "attackCopied", seat: this.s.current, attack: slot, card: source });
  }

  closeChain() {
    delete this.s.progress.strike;
  }

  strike(granted: boolean) {
    const s = this.s;
    s.progress.strike = {
      user: s.players[s.current].active!.id,
      turn: s.turn,
      count: (s.progress.strike?.count ?? 0) + 1,
      granted,
    };
  }

  batch(cards: string[], target: number) {
    const s = this.s,
      p = s.players[s.current],
      host = board(p)[target]!,
      refs = handRefs(s, s.current);
    const ids = cards.map((x) => p.hand[refs.indexOf(x)]!);
    if (this.handEnergyFrame(ids, host)) return;
    p.hand = p.hand.filter((x) => !ids.includes(x));
    p.epoch++;
    p.attached = true;
    s.events.push({ type: "attach", seat: s.current, card: ids[0]! });
    s.events.push({ type: "attachBatch", seat: s.current, target: host.id, members: ids });
    this.deferTriggers = true;
    for (const id of ids) this.bind(id, host, "hand");
    this.deferTriggers = false;
    this.drain(1);
    if (s.triggers.length && this.interrupt({ kind: "batch" })) return;
    if (s.triggers.length && s.config.rules.granular) this.pause({ kind: "batch" });
    else this.drain();
  }

  lock(kind: "trainer" | "protection" | "survival" | "tails" | "hand" | "trainer_hand") {
    const s = this.s,
      seat = other(this.effectSeat);
    s.progress.locks[kind] = {
      seat,
      turn: s.players[seat].personalTurns + 1,
      ...(kind === "trainer" || kind === "tails" || kind === "hand" || kind === "trainer_hand"
        ? {}
        : { target: s.players[this.effectSeat].active!.id }),
    };
  }

  designate(i: number) {
    if (i !== 2) this.s.progress.designated = i === 0;
  }

  failure(id?: string) {
    if (id) this.s.progress.failureMove = id;
    else delete this.s.progress.failureMove;
  }

  endCause() {
    const g = this.s.progress;
    g.ending =
      g.endTurn === "ability" ? "ability" : g.endTurn ? "supporter" : g.strike ? "attack" : "pass";
    delete g.endTurn;
  }

  override interrupt(task: Task) {
    if (!this.capacity()) return false;
    this.s.progress.interrupted = task;
    return true;
  }

  restoreTask() {
    const g = this.s.progress;
    g.task = g.interrupted!;
    delete g.interrupted;
  }

  requireEnd(required: boolean) {
    if (required) this.s.progress.endTurn = true;
  }

  releaseBorrow() {
    delete this.s.progress.borrowed;
  }

  borrow(t: Extract<Task, { kind: "borrow" }>, index: number) {
    const s = this.s,
      card = t.cards[index - 1],
      f = s.stack.at(-1)!;
    if (!card) {
      this.complete({ actualCount: 0, executed: false, visibleChange: false, blocked: false });
      return;
    }
    if (t.from === "own_hand") {
      this.discard([card]);
      if (!s.players[this.effectSeat].discard.includes(card)) {
        this.complete({ actualCount: 0, executed: false, visibleChange: true, blocked: true });
        return;
      }
    }
    const d = definition(s, card),
      text = t.from === "rival_hand" ? rewritten(s, other(this.effectSeat), d) : d;
    if (text.category !== "trainer") throw Error("invalid loan");
    if (text.effect.some((n) => n.kind === "borrow")) throw new Unresolved("nested supporter");
    s.progress.borrowed = { card, from: t.from, parent: f.frameId };
    this.pushFrame(
      text.effect.filter((x) => x.kind !== "dispose_in_use"),
      f.sourceCards,
      "parent",
    );
  }

  takeTask() {
    const t = this.s.progress.task!;
    this.s.progress.task = null;
    return t;
  }

  revealSigns(round: number, A: HandSign, B: HandSign) {
    const winner = outcome(A, B);
    this.s.progress.rps.push({ round, A, B, winner });
    this.s.events.push({ type: "rpsReveal", round, winner });
    return winner;
  }

  acceptNamedTrigger(group: string) {
    this.s.players[this.effectSeat].namedAbilityUsed.push(group);
  }
}
