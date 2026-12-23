import {
  prizeOpportunity,
  ensureResolved,
  Unresolved,
  dreamCandidates,
  protectedTarget,
} from "../modifiers/rules.js";
import { digest, intent, stateDigest } from "../state/evidence.js";
import { project } from "../visibility/projector.js";
import { canBenchBasic, isBasic, isHandCost, other, type SeatId } from "../domain/content.js";
import {
  ENGINE_VERSION,
  type CardInstanceId,
  type EnergyAttributeCode,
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
import {
  definition,
  pokemon,
  board,
  handRefs,
  top,
  remainingHP,
  remainingPrizes,
} from "../state/queries.js";
import { movableBasicEnergy, discardBenchMatch } from "../choices/filters.js";
import { promptFor } from "../legality/queries.js";
import type { DamageCalculationTrace } from "../damage/pipeline.js";
import type { VictoryFacts } from "../checkpoints/victory.js";
import { healthy, applyCondition, type ConditionSpec } from "../conditions/index.js";
import { turnUsage } from "../usage/index.js";
import { destination as replaceDiscard } from "../triggers/replacement.js";
import { reaction, type Trigger } from "../triggers/queue.js";
import {
  anchorModifier,
  overflows,
  effectiveTools,
  values,
  queryEffectiveAbilities,
  canAttachEnergy,
  protectsFromAbility,
  live,
} from "../modifiers/index.js";
import type { Action } from "../state/model.js";
import { has, field, rewritten, actor } from "../modifiers/rules.js";
import type { HandSign } from "../state/model.js";
import { outcome, type Task } from "../resolution/progress.js";
import { queryEffectiveMaxHP, queryEffectiveBenchLimit, suppressed } from "../modifiers/index.js";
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
      if (s.window === "M") s.events.push({ type: "handPlayed", seat, card });
      s.events.push({ type: "play", seat, card });
      return {
        id: ("entity:" + card + ":" + s.commitVersion) as InPlayEntityId,
        layers: [
          {
            id: ("form:" + card + ":" + s.commitVersion) as FormId,
            cards: [card],
            card,
            role: "pokemon",
          },
        ],
        attachments: [],
        damageCounters: 0,
        statuses: [],
        conditions: healthy(),
        formGeneration: 1,
        enteredPlayTurn: s.turn,
        lastEvolvedTurn: null,
        evolutionEligibleTurn: s.turn,
      };
    }
    if (active) {
      p.active = entity(active);
      const cards = p.deck.splice(0, 6);
      s.events.push({ type: "prizesPlaced", seat, cards });
      p.prizes = cards.map((card, slot) => ({ card, slot }));
    }
    const placed = bench.map(entity);
    p.bench.push(...placed);
    p.hand = hand.filter((_, i) => refs[i] !== active && !bench.includes(refs[i]!));
    p.epoch++;
    // Setup and moves from the deck, prizes or discard are not hand plays in M.
    if (s.window === "M" && !active) {
      for (const host of placed) {
        const effects = queryEffectiveAbilities(s, host).flatMap((a): EffectNode[] => {
          if (a.activation?.trigger !== "hand_to_bench") return [];
          if (typeof a.quota !== "object") return a.activation.effect;
          const option = a.activation.effect[0];
          if (option?.kind !== "optional" || p.namedAbilityUsed.includes(a.quota.group)) return [];
          return [{ ...option, usageGroup: a.quota.group }];
        });
        if (effects.length) this.pushFrame(effects, [top(host)], "M");
      }
    }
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
  attach(ref: string, target: number) {
    const s = this.s,
      seat = s.current,
      p = s.players[seat],
      e = board(p)[target]!;
    const source = p.hand[handRefs(s, seat).indexOf(ref)]!;
    if (this.handEnergyFrame([source], e)) return;
    const card = p.hand.splice(handRefs(s, seat).indexOf(ref), 1)[0]!;
    p.epoch++;
    p.attached = true;
    this.bind(card, e, "hand");
    s.events.push({ type: "attach", seat, card });
  }
  // Reserve the hand sources until the discard cost is paid. A capture search
  // follows attachment, and only happens for cards actually played from hand.
  private handEnergyFrame(cards: CardInstanceId[], host: InPlayEntityRecord) {
    const s = this.s;
    const profiles = cards.map((card) => definition(s, card).energyProfile);
    const cost = profiles.filter((p) => p?.text === "aurora").length;
    const captures = suppressed(s, host) ? 0 : profiles.filter((p) => p?.text === "capture").length;
    if (!cost && !captures) return false;
    const nodes: EffectNode[] = [];
    if (cost) nodes.push({ kind: "pay_discard_cost", count: cost });
    nodes.push({ kind: "attach_hand_energy" });
    for (let i = 0; i < captures; i++) nodes.push({ kind: "capture_search" });
    this.pushFrame(nodes, cards, "M", host.id);
    return true;
  }
  finishHandEnergy() {
    const s = this.s,
      p = s.players[s.current],
      f = s.stack.at(-1)!;
    const host = board(p).find((e) => e.id === f.iterationTarget)!;
    const cards = f.sourceCards;
    if (!host || cards.some((card) => !p.hand.includes(card)))
      throw Error("hand energy left its source");
    p.hand = p.hand.filter((card) => !cards.includes(card));
    p.epoch++;
    p.attached = true;
    if (cards.length > 1) {
      s.events.push({ type: "attach", seat: s.current, card: cards[0]! });
      s.events.push({ type: "attachBatch", seat: s.current, target: host.id, members: cards });
    }
    for (const card of cards) this.bind(card, host, "hand");
    if (cards.length === 1) s.events.push({ type: "attach", seat: s.current, card: cards[0]! });
    return cards.length;
  }
  bind(card: CardInstanceId, e: InPlayEntityRecord, originZone: Trigger["originZone"]) {
    const s = this.s,
      d = definition(s, card);
    e.attachments.push({
      id: ("attachment:" + card + ":" + s.commitVersion) as AttachmentId,
      host: e.id,
      card,
      role:
        d.asAttachment ??
        (d.category === "energy" ? (d.basic ? "basic_energy" : "special_energy") : "pokemon_tool"),
    });
    const common = {
      sourceEntityId: e.id,
      sourceCardId: card,
      owner: s.instances[card]!.owner,
      scope: "entity",
      duration: "while_in_play",
    } as const;
    if (d.hpBonus)
      s.modifiers.push({
        ...common,
        id: "hp:" + card,
        kind: "max_hp",
        value: d.hpBonus,
        ...(d.hpBonusBasicOnly || d.energyProfile?.hpBonusAttribute
          ? {
              filter: {
                ...(d.hpBonusBasicOnly ? { basic: true } : {}),
                ...(d.energyProfile?.hpBonusAttribute
                  ? { pokemonType: d.energyProfile.hpBonusAttribute }
                  : {}),
              },
            }
          : {}),
        ...(d.category === "energy" && !d.basic ? { specialText: true } : {}),
      });
    if (d.damageOut)
      s.modifiers.push({
        ...common,
        id: "damage:" + card,
        kind: "damage_out",
        value: d.damageOut,
        specialText: d.category === "energy" && !d.basic,
        ...(d.energyProfile?.damageOutAttribute || d.energyProfile?.damageOutActiveOnly
          ? {
              filter: {
                ...(d.energyProfile?.damageOutAttribute
                  ? { pokemonType: d.energyProfile.damageOutAttribute }
                  : {}),
                ...(d.energyProfile?.damageOutActiveOnly ? { opponentActiveOnly: true } : {}),
              },
            }
          : {}),
      });
    this.trigger(e, card, "attached", originZone);
  }
  retreat(bench: number, indices: number[]) {
    const s = this.s,
      seat = s.current,
      p = s.players[seat],
      active = p.active!;
    const discard = indices.map((i) => active.attachments[i]!.card);
    active.attachments = active.attachments.filter((_, i) => !indices.includes(i));
    this.send(discard, active);
    this.clear(active);
    p.retreated = true;
    p.active = p.bench[bench]!;
    this.activate(seat);
    p.bench[bench] = active;
    ensureResolved(s);
    s.events.push({
      type: "retreat",
      seat,
      discard: discard.filter((id) => p.discard.includes(id)),
    });
  }
  attack(attack: string, card?: CardInstanceId) {
    this.s.events.push({
      type: "attack",
      seat: this.s.current,
      attack,
      ...(card ? { card } : {}),
    });
  }
  discardTopEnergyCount(count: number) {
    const s = this.s,
      p = s.players[s.current],
      cards = p.deck.splice(0, count);
    this.send(cards);
    return cards.filter((id) => p.discard.includes(id) && definition(s, id).category === "energy")
      .length;
  }
  discardTop(seat: SeatId, count: number) {
    const cards = this.s.players[seat].deck.splice(0, count);
    this.send(cards);
    return cards.length;
  }
  damage(
    seat: SeatId,
    trace: DamageCalculationTrace,
    e: InPlayEntityRecord,
    bonusPrize = 0,
    basicOnly = true,
  ) {
    const opponent = seat !== this.s.current;
    const full = e.damageCounters === 0,
      lethal = trace.D6 > 0 && trace.D6 >= remainingHP(this.s, e);
    if (opponent && lethal) {
      const extra = values(
        this.s,
        this.s.current,
        "attack_damage_prize",
        this.s.players[this.s.current].active!,
        undefined,
        e,
      ).reduce((sum, n) => sum + n, 0);
      const count = extra + (!basicOnly || isBasic(pokemon(this.s, e)) ? bonusPrize : 0);
      if (count) (this.s.progress.attackPrizeBonus ??= []).push({ target: e.id, count });
    }
    if (opponent && trace.D6 > 0 && this.s.progress.hit)
      (this.s.progress.earlierHits ??= []).push(this.s.progress.hit);
    if (opponent && trace.D6 > 0)
      this.s.progress.hit = {
        target: e.id,
        full,
        lethal,
        damage: trace.D6,
      };
    e.damageCounters += trace.D6 / 10;
    if (opponent && trace.D6 > 0) this.s.attackDamaged.push(e.id);
    else if (trace.input.prevented && trace.D5)
      this.s.events.push({ type: "effectBlocked", seat, target: e.id, count: trace.D5 / 10 });
    if (trace.D6)
      this.s.events.push({
        type: "damage",
        seat,
        ...(trace.input.bench ? { bench: this.s.players[seat].bench.indexOf(e) } : {}),
        target: e.id,
        full,
        lethal,
        maxHP: queryEffectiveMaxHP(this.s, e),
        trace,
        remaining: remainingHP(this.s, e),
      });
  }
  markOpponentKnockout() {
    const s = this.s,
      seat = other(s.current),
      e = s.players[seat].active!;
    if (
      protectedTarget(s, e) ||
      (e.protections?.preventAttackEffects ?? pokemon(s, e).protections?.preventAttackEffects)
    ) {
      s.events.push({ type: "effectBlocked", seat, target: e.id, count: 1 });
      return false;
    }
    e.pendingKnockout = true;
    return true;
  }
  markSourceKnockout(card: CardInstanceId) {
    const e = board(this.s.players[this.s.current]).find(
      (host) => top(host) === card || host.attachments.some((a) => a.card === card),
    );
    if (!e) throw new Unresolved("knockout source left play");
    e.pendingKnockout = true;
  }
  knockout(seat: SeatId, index?: number) {
    const s = this.s,
      p = s.players[seat],
      e = index === undefined ? p.active! : p.bench[index]!;
    const prizes = values(s, seat, "zero_prize", e).length
      ? 0
      : Math.max(
          0,
          (pokemon(s, e).prizes ?? 1) +
            effectiveTools(s, e).reduce((n, a) => n + (definition(s, a.card).prizeDelta ?? 0), 0) +
            values(s, seat, "extra_prize", e).reduce((a, b) => a + b, 0) +
            (s.progress.attackPrizeBonus ?? [])
              .filter((bonus) => bonus.target === e.id)
              .reduce((sum, bonus) => sum + bonus.count, 0),
        );
    // Resolve the draw before discard replacements and before Prize selection.
    // Only a lethal hit in the current attack qualifies, never counters,
    // conditions, a lost HP bonus or a direct knockout effect.
    const attackStart = s.events.findLastIndex((event) => event.type === "attack");
    if (
      s.checkpointOrigin === "attack" &&
      seat !== s.current &&
      s.progress.strike?.turn === s.turn &&
      attackStart >= 0 &&
      s.events
        .slice(attackStart)
        .some((event) => event.type === "damage" && event.target === e.id && event.lethal) &&
      remainingHP(s, e) <= 0 &&
      !suppressed(s, e) &&
      e.attachments.some(
        (a) => a.role === "special_energy" && definition(s, a.card).energyProfile?.text === "gift",
      )
    ) {
      this.draw(seat, "effect", Math.min(p.deck.length, Math.max(0, 7 - p.hand.length)));
    }
    this.remove(
      seat,
      e,
      s.stadium && definition(s, s.stadium.card).stadiumRule === "knockouts_to_lost"
        ? "lost_zone"
        : "discard",
    );
    const knockoutId = s.events.length;
    s.events.push({
      type: "knockout",
      seat,
      card: top(e),
      knockoutId,
      prizes,
      origin: s.checkpointOrigin,
    });
    for (let i = 0; i < prizes; i++) s.pendingPrizes.push({ seat: other(seat), knockoutId });
  }
  effectCheckpoint() {
    this.s.checkpointOrigin = "effect";
  }
  capPrizes() {
    const s = this.s;
    delete s.progress.attackPrizeBonus;
    const remaining = {
      A: remainingPrizes(s.players.A),
      B: remainingPrizes(s.players.B),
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
    s.progress.concealed = {
      seat,
      ...(s.progress.concealed?.faceUp ? { faceUp: s.progress.concealed.faceUp } : {}),
      slots: [...(s.progress.concealed?.slots ?? []), slot],
      handCount: s.progress.concealed?.handCount ?? p.hand.length,
    };
    if (item.faceUp) {
      const past = s.progress.concealed.faceUp ?? [];
      s.progress.concealed.faceUp = [...past, { slot, card }];
    }
    delete item.faceUp;
    item.card = null;
    const { knockoutId } = s.pendingPrizes.shift()!;
    if (s.events[knockoutId]?.type === "bonusPrize")
      s.progress.bonusDepth = (s.progress.bonusDepth ?? 0) + 1;
    const place = s.progress.bonusDepth ? "unshift" : "push";
    s.staging[place]({
      owner: seat,
      slot,
      card,
      purpose: "prize_h_window",
      frameId: null,
      disposal: "hand",
    });
    this.window("H");

    s.events.push({ type: "prize", knockoutId, seat, slot, card });
  }
  activate(seat: SeatId) {
    this.s.progress.activeSince[seat] = this.s.events.length;
    this.s.events.push({ type: "activation", seat });
  }
  promote(seat: SeatId, i: number) {
    const p = this.s.players[seat];
    p.active = p.bench.splice(i, 1)[0]!;
    this.activate(seat);
    ensureResolved(this.s);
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
    const s = this.s,
      p = s.players[s.current];
    for (const t of s.progress.delayed.splice(0)) {
      const host = board(p).find((x) => x.id === t.host);
      if (
        !host ||
        !p.discard.includes(t.card) ||
        s.events.slice(t.event + 1).some((x) => x.type === "attached" && x.card === t.card)
      )
        continue;
      p.discard.splice(p.discard.indexOf(t.card), 1);
      this.bind(t.card, host, "discard");
    }
    this.window("A6");
    this.s.events.push({ type: "attackDamageRecipients", targets: this.s.attackDamaged });
    this.s.attackDamaged = [];
    this.s.modifiers = this.s.modifiers.filter((m) => m.duration !== "until_attack_end");
    this.window("A7");
  }
  pushFrame(
    nodes: EffectNode[],
    sourceCards: CardInstanceId[],
    returnTarget: ResolutionFrame["returnTarget"],
    iterationTarget?: InPlayEntityId,
    remainingIterationTargets?: InPlayEntityId[],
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
      ...(remainingIterationTargets ? { remainingIterationTargets } : {}),
    });
  }
  expandStep(nodes: EffectNode[]) {
    const f = this.s.stack.at(-1)!;
    f.nodes.splice(f.stepIndex, 1, ...clone(nodes));
  }
  returnCardsToDeck(cards: CardInstanceId[]) {
    const p = this.s.players[this.s.current];
    this.reveal(cards);
    p.hand = p.hand.filter((c) => !cards.includes(c));
    p.deck.push(...cards);
    if (cards.length) {
      p.epoch++;
      this.s.events.push({ type: "handCardsReturned", seat: this.s.current, cards });
    }
  }
  planEvolution(index: number) {
    const s = this.s,
      p = s.players[s.current],
      f = s.stack.at(-1)!;
    f.evolution = { targets: [board(p)[index]!.id], choices: [] };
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
  discard(cards: CardInstanceId[], cost = false, lost = false) {
    const s = this.s,
      seat = s.current,
      p = s.players[seat];
    if (cost) for (const frame of s.stack) frame.costCommitted = true;
    if (!cards.length) return;
    p.hand = p.hand.filter((x) => !cards.includes(x));
    p.epoch++;
    this.send(cards, undefined, true, lost);
  }
  reveal(cards: CardInstanceId[]) {
    if (cards.length) this.s.events.push({ type: "cardsRevealed", seat: this.s.current, cards });
  }
  resolveInspectedHand(cards: CardInstanceId[], bench: boolean) {
    const s = this.s,
      seat = other(s.current),
      p = s.players[seat];
    this.inspectRivalHand();
    const moving = bench
      ? cards
      : p.hand.filter((id) => {
          const d = definition(s, id);
          return d.category === "trainer" && d.subtype === "supporter";
        });
    if (!moving.length) return 0;
    p.hand = p.hand.filter((id) => !moving.includes(id));
    p.epoch++;
    if (bench) {
      s.events.push({ type: "handCardsBenched", seat, cards: moving });
      // Effect placement is not a play by the hand's owner and must not trigger their on-play abilities.
      for (const id of moving) this.placeOnBench(seat, id);
    } else this.send(moving, undefined, true);
    return moving.length;
  }
  inspectRivalHand() {
    const s = this.s;
    s.events.push({
      type: "cardsInspected",
      seat: s.current,
      cards: [...s.players[other(s.current)].hand],
    });
  }
  selectBlindHandCard(index: number, count: number) {
    const f = this.s.stack.at(-1)!;
    const indices = [...(f.blindSelected ?? []), index];
    if (indices.length < Math.min(count, this.s.players[other(this.s.current)].hand.length)) {
      f.blindSelected = indices;
      return;
    }
    delete f.blindSelected;
    this.inspectOpponentCards(indices);
  }
  inspectOpponentCards(indices: number[]) {
    const s = this.s,
      hand = s.players[other(s.current)].hand;
    s.random = shuffle(s.random, "blind-hand-choice", hand.length);
    const positions = s.random.records.at(-1)!.result as number[];
    s.stack.at(-1)!.inspectedCards = indices.map((i) => hand[positions[i]!]!);
  }
  shuffleInspectedCards() {
    const s = this.s,
      seat = other(s.current),
      p = s.players[seat],
      f = s.stack.at(-1)!;
    const cards = f.inspectedCards!;
    if (cards.some((id) => !p.hand.includes(id))) throw Error("inspected card left hand");
    p.hand = p.hand.filter((id) => !cards.includes(id));
    p.deck.push(...cards);
    delete f.inspectedCards;
    this.shuffleDeck(seat);
    return cards.length;
  }
  inspectOpponent(index: number) {
    const s = this.s;
    const hand = s.players[other(s.current)].hand;
    // A face-down position must not identify a known card just put into the hand.
    s.random = shuffle(s.random, "blind-hand-choice", hand.length);
    const positions = s.random.records.at(-1)!.result as number[];
    s.stack.at(-1)!.inspected = hand[positions[index]!]!;
  }
  shuffleInspected() {
    const s = this.s,
      seat = other(s.current),
      p = s.players[seat],
      f = s.stack.at(-1)!;
    const index = p.hand.indexOf(f.inspected!);
    if (index < 0) throw Error("inspected card left hand");
    p.deck.push(...p.hand.splice(index, 1));
    delete f.inspected;
    this.shuffleDeck(seat);
  }
  swapHandDeckTop(card: CardInstanceId) {
    const p = this.s.players[this.s.current];
    const index = p.hand.indexOf(card);
    if (index < 0 || !p.deck.length) throw Error("invalid top exchange");
    [p.deck[0], p.hand[index]] = [card, p.deck[0]!];
    p.epoch++;
    this.s.events.push({ type: "handDeckTopSwapped", seat: this.s.current });
  }
  prepareEnergy(cards: CardInstanceId[]) {
    this.s.stack.at(-1)!.pendingEnergy = { cards, next: 0 };
  }
  takeRemainingTop(count: number) {
    const p = this.s.players[this.s.current];
    const cards = p.deck.splice(0, count);
    p.hand.push(...cards);
    return cards.length;
  }
  attachNextEnergy(index: number, sameHost = false) {
    const s = this.s,
      seat = s.current,
      p = s.players[seat],
      f = s.stack.at(-1)!;
    const plan = f.pendingEnergy!;
    do {
      const card = plan.cards[plan.next++]!;
      const i = p.deck.indexOf(card);
      if (i < 0) throw Error("selected energy left deck");
      p.deck.splice(i, 1);
      this.bind(card, board(p)[index]!, "deck");
    } while (sameHost && plan.next < plan.cards.length);

    if (plan.next < plan.cards.length) return;
    delete f.pendingEnergy;
    return plan.cards;
  }
  attachEffectEnergy(card: CardInstanceId, index: number, zone: "hand" | "discard") {
    const s = this.s,
      p = s.players[s.current],
      host = board(p)[index]!;
    const pos = p[zone].indexOf(card);
    if (pos < 0 || !host) throw Error("selected Energy left source zone");
    p[zone].splice(pos, 1);
    if (zone === "hand") {
      p.epoch++;
      s.events.push({ type: "handPlayed", seat: s.current, card });
    } else s.progress.delayed = s.progress.delayed.filter((x) => x.card !== card);
    this.bind(card, host, zone);
  }
  attachNextEffectEnergy(index: number, zone: "hand" | "discard", sameHost = false) {
    const f = this.s.stack.at(-1)!;
    const plan = f.pendingEnergy!;
    do {
      this.attachEffectEnergy(plan.cards[plan.next++]!, index, zone);
    } while (sameHost && plan.next < plan.cards.length);
    if (plan.next < plan.cards.length) return;
    delete f.pendingEnergy;
    return plan.cards;
  }
  takeFromTop(cards: CardInstanceId[], step: Extract<EffectNode, { kind: "look_top" }>) {
    const p = this.s.players[this.s.current];
    const viewed = p.deck.splice(0, step.count);
    if (cards.some((card) => !viewed.includes(card))) throw Error("card outside viewed portion");
    if (step.filter) this.reveal(cards);
    p.hand.push(...cards);
    const remainder = viewed.filter((id) => !cards.includes(id));
    if (step.remainderDestination === "lost_zone") this.send(remainder, undefined, false, true);
    else if (step.remainderDestination === "discard") this.send(remainder);
    else if (step.remainderDestination === "deck_shuffle") {
      p.deck.unshift(...remainder);
      this.shuffleDeck();
    } else if (step.filter && !step.remainderDestination) {
      // Legacy filtered looks have a separate shuffle step.
      p.deck.unshift(...remainder);
    } else p.deck.push(...remainder);
  }
  take(
    cards: CardInstanceId[],
    step: Extract<EffectNode, { kind: "search_deck" | "bench_from_discard" }>,
    seat = this.s.current,
  ) {
    const p = this.s.players[seat];
    const from = step.kind === "bench_from_discard" ? "discard" : "deck";
    const bench =
      step.kind === "bench_from_discard" ||
      step.filter === "bench_basic" ||
      step.filter === "bench_named";
    if (
      bench &&
      (cards.length + p.bench.length > queryEffectiveBenchLimit(this.s, seat) ||
        cards.some((id) => {
          const d = definition(this.s, id);
          return (
            !p[from].includes(id) ||
            (step.kind === "search_deck" && step.filter === "bench_named"
              ? d.category !== "pokemon" || d.name !== step.name || d.stage === "vunion"
              : step.kind === "bench_from_discard"
                ? !discardBenchMatch(d, step)
                : !canBenchBasic(d))
          );
        }))
    )
      throw Error("invalid direct placement");
    p[from] = p[from].filter((id) => !cards.includes(id));
    if (bench) {
      for (const id of cards) this.placeOnBench(seat, id);
      return;
    }
    p.hand.push(...cards);
  }
  recover(cards: CardInstanceId[], destination: "hand" | "deck" | "deck_top") {
    const p = this.s.players[this.s.current];
    p.discard = p.discard.filter((id) => !cards.includes(id));
    if (destination === "deck_top") {
      p.deck.unshift(...cards);
    } else p[destination].push(...cards);
  }
  returnHand(seat: SeatId, destination: "bottom" | "deck") {
    const s = this.s,
      p = s.players[seat],
      cards = p.hand.splice(0);
    if (destination === "deck") {
      p.deck.push(...cards);
      this.shuffleDeck(seat);
      // A nonempty deck can be shuffled even if the hand was empty.
      return cards.length || Number(p.deck.length > 0);
    }
    if (!cards.length) return 0;
    s.random = shuffle(s.random, "shuffle-hand-" + seat, cards.length);
    const order = s.random.records.at(-1)!.result as number[];
    p.deck.push(...order.map((i) => cards[i]!));
    p.epoch++;
    return cards.length;
  }
  shuffleDeck(seat = this.s.current) {
    const s = this.s,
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
    healOutgoing = 0,
  ) {
    const s = this.s,
      p = s.players[seat],
      active = p.active!,
      bench = p.bench[index]!,
      e = target === "active" ? active : bench;
    const protection = { ...pokemon(s, e).protections, ...e.protections };
    if (
      protection.preventSwitch ||
      (source === "ability" && protectsFromAbility(s, e, s.current)) ||
      (source === "attack" && (protection.preventAttackEffects || protectedTarget(s, e))) ||
      (source === "trainer" && protection.preventTrainerEffects)
    ) {
      s.events.push({ type: "effectBlocked", seat, target: e.id, count: 1 });
      return false;
    }
    this.clear(active);
    p.bench[index] = active;
    p.active = bench;
    this.activate(seat);
    ensureResolved(s);
    s.events.push({ type: "switched", seat });
    if (healOutgoing)
      active.damageCounters = Math.max(0, active.damageCounters - healOutgoing / 10);
    return true;
  }
  selectTransferTarget(index: number) {
    const s = this.s,
      f = s.stack.at(-1)!;
    if (f.transfer) f.transfer.to = board(s.players[other(f.controller)])[index]!.id;
    else f.transfer = { from: board(s.players[f.controller])[index]!.id };
  }
  moveCounters(count: number) {
    const s = this.s,
      f = s.stack.at(-1)!,
      seat = other(f.controller);
    const from = board(s.players[f.controller]).find((e) => e.id === f.transfer!.from)!;
    const to = board(s.players[seat]).find((e) => e.id === f.transfer!.to)!;
    from.damageCounters -= count;
    const blocked = this.isPokemonAbility() && protectsFromAbility(s, to, f.controller);
    if (blocked) {
      s.events.push({ type: "damageCountersRemoved", seat: f.controller, source: from.id, count });
      s.events.push({ type: "effectBlocked", seat, target: to.id, count });
    } else {
      to.damageCounters += count;
      s.events.push({ type: "damageCountersMoved", seat, source: from.id, target: to.id, count });
    }
    delete f.transfer;
    return { selectedTargets: [from.id, to.id], blocked };
  }
  moveCountersFromEach(target: InPlayEntityRecord, max: number) {
    const s = this.s,
      seat = other(s.current);
    const blocked = !!(
      protectedTarget(s, target) ||
      (target.protections?.preventAttackEffects ??
        pokemon(s, target).protections?.preventAttackEffects)
    );
    let total = 0;
    for (const source of board(s.players[s.current])) {
      const count = Math.min(max, source.damageCounters);
      if (!count) continue;
      source.damageCounters -= count;
      total += count;
      if (blocked)
        s.events.push({ type: "damageCountersRemoved", seat: s.current, source: source.id, count });
      else
        s.events.push({
          type: "damageCountersMoved",
          seat,
          source: source.id,
          target: target.id,
          count,
        });
    }
    if (blocked) s.events.push({ type: "effectBlocked", seat, target: target.id, count: total });
    else target.damageCounters += total;
    return { count: total, blocked };
  }
  placeCounters(seat: SeatId, e: InPlayEntityRecord, count: number) {
    if (!count) return 0;
    const s = this.s,
      protection = { ...pokemon(s, e).protections, ...e.protections };
    if (
      s.window === "A5"
        ? protectedTarget(s, e) || protection.preventAttackEffects
        : (protection.preventTrainerEffects &&
            s.staging.some((item) => item.purpose === "in_use_trainer")) ||
          (this.isPokemonAbility() && protectsFromAbility(s, e, s.current))
    ) {
      s.events.push({ type: "effectBlocked", seat, target: e.id, count });
      return 0;
    }
    e.damageCounters += count;
    s.events.push({ type: "damageCountersPlaced", seat, target: e.id, count });
    return count;
  }
  private isPokemonAbility() {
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
  send(cards: CardInstanceId[], host?: InPlayEntityRecord, fromHand = false, lost = false) {
    const s = this.s;
    if (!cards.length) return;
    const seat = s.instances[cards[0]!]!.owner,
      p = s.players[seat];
    const disc: CardInstanceId[] = [],
      zone: CardInstanceId[] = [];
    for (const card of cards) {
      const dest = lost ? "lost_zone" : replaceDiscard(s, card, host);
      if (dest === "hand") {
        p.hand.push(card);
        s.events.push({ type: "returned", seat, card });
      } else (dest === "discard" ? disc : zone).push(card);
    }
    if (disc.length) {
      p.discard.push(...disc);
      s.events.push({
        type: "cardsDiscarded",
        seat,
        cards: disc,
        ...(fromHand ? { fromHand: true } : {}),
      });
    }
    if (zone.length) {
      p.lostZone.push(...zone);
      s.events.push({
        type: "cardsLost",
        seat,
        cards: zone,
        ...(fromHand && !disc.length ? { fromHand: true } : {}),
      });
    }
  }
  clearConditions(e: InPlayEntityRecord) {
    e.conditions = healthy();
    e.statuses = [];
  }
  clear(e: InPlayEntityRecord) {
    for (const key of ["survival", "protection"] as const)
      if (this.s.progress.locks[key]?.target === e.id) delete this.s.progress.locks[key];
    this.clearConditions(e);
    this.s.modifiers = this.s.modifiers.filter(
      (m) => !(m.attackApplied && m.scope === "entity" && m.target === e.id),
    );
  }
  remove(
    seat: SeatId,
    e: InPlayEntityRecord,
    destination: "discard" | "hand" | "deck" | "lost_zone" = "discard",
  ) {
    const p = this.s.players[seat];
    const attachments = e.attachments.map((a) => a.card);
    if (destination !== "deck") this.send(attachments, e);
    // The Pokémon consists of its form layers. Attached cards keep their current
    // roles for discard replacements, even when printed as Pokémon.
    const forms = e.layers.flatMap((l) => l.cards);
    if (destination === "hand") {
      p.hand.push(...forms);
      for (const card of forms) this.s.events.push({ type: "returned", seat, card });
    } else if (destination === "deck") {
      p.deck.push(...forms, ...attachments);
      this.shuffleDeck(seat);
    } else this.send(forms, undefined, false, destination === "lost_zone");
    this.clear(e);
    if (p.active === e) p.active = null;
    else p.bench.splice(p.bench.indexOf(e), 1);
  }
  removeFieldCard(
    { owner, host, card }: { owner: SeatId; host?: number; card: CardInstanceId },
    destination: "discard" | "lost_zone",
  ) {
    const s = this.s;
    if (host === undefined) {
      if (s.stadium?.card !== card) throw Error("stadium left play");
      s.overflowFirst = owner;
      s.stadium = null;
      this.send([card], undefined, false, destination === "lost_zone");
    } else {
      const entity = board(s.players[owner])[host]!;
      const index = entity.attachments.findIndex(
        (a) => a.card === card && a.role === "pokemon_tool",
      );
      if (index < 0) throw Error("tool left play");
      this.detach(entity, index, destination === "lost_zone");
    }
    s.modifiers = s.modifiers.filter((m) => live(s, m));
  }
  detach(e: InPlayEntityRecord, i: number, lost = false) {
    const a = e.attachments[i];
    if (!a) return;
    const s = this.s,
      event = s.events.length;
    const qualifies =
      ["A3", "A4", "A5"].includes(s.window) &&
      s.progress.strike?.user === e.id &&
      definition(s, a.card).boomerang &&
      !suppressed(s, e);
    this.send([a.card], e, false, lost);
    if (qualifies && s.players[s.current].discard.includes(a.card)) {
      s.progress.delayed.push({ card: a.card, host: e.id, old: a.id, event });
      s.events.push({ type: "boomerang", card: a.card, event });
    }
    e.attachments.splice(i, 1);
    this.s.modifiers = this.s.modifiers.filter((m) => live(this.s, m));
  }
  capacity() {
    const s = this.s;
    // An energy with an attachment restriction must be discarded as soon as
    // its current host is ineligible and its special text is effective.
    for (const p of Object.values(s.players))
      for (const e of board(p)) {
        for (let i = e.attachments.length - 1; i >= 0; i--) {
          const a = e.attachments[i]!;
          if (
            a.role === "special_energy" &&
            !suppressed(s, e) &&
            definition(s, a.card).energyProfile?.hostTrait &&
            !canAttachEnergy(s, e, definition(s, a.card))
          )
            this.detach(e, i);
        }
      }
    ensureResolved(s);
    s.modifiers = s.modifiers.filter((m) => live(s, m));
    s.pendingOverflows = overflows(s);
    const t = s.pendingOverflows[0];
    if (!t) {
      s.overflowFirst = null;
      return false;
    }
    this.ask("overflow", [t.seat]);
    return true;
  }
  shrink(indices: number[]) {
    const s = this.s,
      t = s.pendingOverflows[0]!,
      p = s.players[t.seat];
    for (const i of [...indices].sort((a, b) => b - a)) {
      if (t.host)
        this.detach(
          board(p).find((e) => e.id === t.host)!,
          i,
        );
      else this.remove(t.seat, p.bench[i]!);
    }
  }
  trigger(
    e: InPlayEntityRecord,
    card: CardInstanceId,
    type: Trigger["type"],
    originZone: Trigger["originZone"],
  ) {
    const s = this.s,
      p = s.players[s.current];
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
      p = s.players[s.current];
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
        this.swap(s.current, p.bench.indexOf(host), "bench", "ability");
      if (
        effect === "devolve" &&
        board(s.players[other(s.current)]).some((x) => x.layers.length > 1)
      )
        this.pushFrame([{ kind: "optional", nodes: [{ kind: "devolve" }] }], [t.card], "M");
    }
  }
  devolve(e: InPlayEntityRecord, to: "hand" | "discard" | "deck" = "hand") {
    if (
      e.layers.length < 2 ||
      (this.s.window === "A5" && protectedTarget(this.s, e)) ||
      (this.isPokemonAbility() && protectsFromAbility(this.s, e, this.s.current))
    )
      return;
    const s = this.s,
      layer = e.layers.pop()!,
      p = s.players[s.instances[layer.card]!.owner];
    if (to === "discard") this.send(layer.cards);
    else p[to].push(...layer.cards);
    e.evolutionEligibleTurn = s.turn;
    e.formGeneration++;
    e.layers.at(-1)!.id = ("form:" +
      top(e) +
      ":" +
      s.commitVersion +
      ":" +
      e.formGeneration) as FormId;
    if (e === p.active) this.activate(s.instances[top(e)]!.owner);
    const poison = e.conditions.poison;
    this.clear(e);
    ensureResolved(s);
    if (field(s, other(s.instances[top(e)]!.owner), "poison_sac")) e.conditions.poison = poison;
  }
  power(
    powerKind: "vstar" | "gx",
    slot: string,
    sourceCardId: CardInstanceId,
    grantAttachmentId?: string,
  ) {
    const s = this.s,
      seat = s.current;
    s.players[seat][powerKind === "gx" ? "gxUsed" : "vstarUsed"] = true;
    s.events.push({
      type: "power",
      seat,
      powerKind,
      slot,
      sourceCardId,
      ...(grantAttachmentId ? { grantAttachmentId } : {}),
    });
  }
  dynamic(
    a: Extract<
      Action,
      {
        kind:
          | "assemble"
          | "evolve"
          | "tool"
          | "role"
          | "ability"
          | "stadium"
          | "use_stadium"
          | "discard_self";
      }
    >,
  ) {
    const s = this.s,
      seat = s.current,
      p = s.players[seat];
    if (a.kind === "assemble") {
      const cards = a.parts.map((i) => p.discard[i]!),
        card = cards[0]!;
      p.discard = p.discard.filter((x) => !cards.includes(x));
      p.vunionAssembled.push(a.group);
      p.bench.push({
        id: ("entity:" + card + ":" + s.commitVersion) as InPlayEntityId,
        layers: [{ id: ("form:" + card) as FormId, card, cards, role: "pokemon" }],
        attachments: [],
        statuses: [],
        conditions: healthy(),
        damageCounters: 0,
        enteredPlayTurn: s.turn,
        evolutionEligibleTurn: s.turn,
        lastEvolvedTurn: null,
        formGeneration: 1,
      });
      return;
    }
    if (a.kind === "use_stadium") {
      const source = s.stadium!.card,
        d = definition(s, source);
      if (d.category !== "trainer" || d.subtype !== "stadium") throw Error("invalid stadium");
      p.stadiumUsed = true;
      this.pushFrame(d.effect, [source], "M");
      return;
    }
    if (a.kind === "discard_self") return this.remove(seat, board(p)[a.target]!);
    if (a.kind === "ability") {
      const e = board(p)[a.target]!,
        ability = queryEffectiveAbilities(s, e).find(
          (x) => x.id === a.slot && x.attachment === a.attachment,
        )!,
        grant = a.attachment === undefined ? undefined : e.attachments[a.attachment],
        source = grant?.card ?? top(e);
      if (ability.powerKind) this.power(ability.powerKind, a.slot, source, grant?.id);
      if (ability.quota !== "unlimited") {
        p.entityAbilityUsed.push(e.id + "/" + a.slot);
        p.namedAbilityUsed.push(typeof ability.quota === "object" ? ability.quota.group : a.slot);
      }
      if (ability.activation?.trigger === "manual") {
        if (ability.activation.endTurn) s.progress.endTurn = "ability";
        this.pushFrame(ability.activation.effect, [source], "M");
      } else if (ability.mechanic === "heal") e.damageCounters = 0;
      else
        this.pushFrame([{ kind: "search_deck", max: 1 }, { kind: "shuffle_deck" }], [source], "M");
      return;
    }
    const refs = handRefs(s, seat),
      card = p.hand[refs.indexOf(a.card)]!;
    const play = (id: CardInstanceId) => {
      p.hand.splice(p.hand.indexOf(id), 1);
      p.epoch++;
      s.events.push({ type: "handPlayed", seat, card: id });
    };
    if (a.kind === "evolve" && a.candy) {
      const item = p.hand[refs.indexOf(a.candy)]!;
      play(item);
      this.send([item]);
    }
    play(card);
    if (a.kind === "stadium") {
      // Usage belongs to the Stadium in play, not to all Stadiums with activated effects.
      delete s.players.A.stadiumUsed;
      delete s.players.B.stadiumUsed;
      p.stadiumPlayed = true;
      if (s.stadium) {
        // Only losing an expanded Bench gives the outgoing owner priority.
        // A new reduction after a neutral Stadium starts with its own owner.
        if (definition(s, s.stadium.card).stadiumRule === "expand")
          s.overflowFirst = s.stadium.owner;
        const alsoDiscardIncoming =
          definition(s, s.stadium.card).stadiumRule === "discard_replacing_stadium";
        this.send([s.stadium.card]);
        if (alsoDiscardIncoming) {
          // The incoming Stadium was played from hand, but never applies its effects.
          s.stadium = null;
          this.send([card]);
          return;
        }
      }
      s.stadium = { card, owner: seat, enteredAtCommit: s.commitVersion + 1 };
      return;
    }
    const e = board(p)[a.target]!;
    if (a.kind !== "evolve") return this.bind(card, e, "hand");
    this.evolve(e, card, "hand");
  }
  selectEvolution(cards: CardInstanceId[]) {
    const s = this.s,
      p = s.players[s.current],
      f = s.stack.at(-1)!;
    if (!f.evolution) {
      f.evolution = {
        targets: cards.map((id) => p.bench.find((e) => top(e) === id)!.id),
        choices: [],
      };
      return;
    }
    // Reserve each selection privately. A skipped search is a choice too.
    const { targets, choices } = f.evolution;
    choices.push(cards[0] ?? null);
    if (choices.length < targets.length) return;
    const chosen = choices.filter((card) => card !== null);
    p.deck = p.deck.filter((card) => !chosen.includes(card));
    for (const [i, card] of choices.entries()) {
      if (card)
        this.evolve(
          board(p).find((e) => e.id === targets[i])!,
          card,
          "deck",
        );
    }
    delete f.evolution;
    return { selectedCards: chosen, selectedTargets: targets };
  }
  private evolve(e: InPlayEntityRecord, card: CardInstanceId, from: "hand" | "deck") {
    const s = this.s,
      seat = s.current,
      p = s.players[seat];
    const retained = definition(s, card).preserveOnEvolution ?? [],
      before = e.conditions;
    this.clear(e);
    if (retained.includes("poison")) e.conditions.poison = before.poison;
    if (retained.includes("burn")) e.conditions.burn = before.burn;
    if (before.exclusive && retained.includes(before.exclusive.kind))
      e.conditions.exclusive = before.exclusive;
    const sac = field(s, other(seat), "poison_sac");
    if (sac) e.conditions.poison = before.poison;
    if (e === p.active) this.activate(seat);
    e.formGeneration++;
    e.lastEvolvedTurn = e.evolutionEligibleTurn = s.turn;
    e.layers.push({
      id: ("form:" + card + ":" + s.commitVersion) as FormId,
      card,
      cards: [card],
      role: "pokemon",
    });
    ensureResolved(s);
    this.trigger(e, card, "evolved", from);
    if (from === "hand" && p.deck.length) {
      const effects = queryEffectiveAbilities(s, e).flatMap((a) =>
        a.activation?.trigger === "hand_evolution" ? a.activation.effect : [],
      );
      if (effects.length) this.pushFrame(effects, [card], "M");
    }
    if (sac && before.poison && p.active === e && has(s, e, "gas"))
      this.pushFrame([{ kind: "optional", nodes: [{ kind: "clear_poison" }] }], [card], "M");
  }
  modify(n: Extract<EffectNode, { kind: "modifier" }>) {
    const s = this.s,
      owner = s.current,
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
  discardExpiringTools() {
    const s = this.s;
    for (const host of board(s.players[s.current])) {
      for (const tool of effectiveTools(s, host)) {
        if (definition(s, tool.card).discardAtTurnEnd)
          this.detach(host, host.attachments.indexOf(tool));
      }
    }
  }
  expire() {
    const s = this.s;
    s.modifiers = s.modifiers.filter(
      (m) => m.expires?.seat !== s.current || m.expires.turn > s.players[s.current].personalTurns,
    );
  }
  queueExtra() {
    this.s.extraTurnQueue.push(this.s.current);
  }
  endTurnKnockouts() {
    const s = this.s,
      p = s.players[s.current],
      active = p.active;
    if (
      !active ||
      !s.modifiers.some(
        (m) =>
          m.kind === "delayed_knockout" &&
          m.target === active.id &&
          m.expires?.seat === s.current &&
          m.expires.turn === p.personalTurns,
      )
    )
      return false;
    active.pendingKnockout = true;
    s.checkpointOrigin = "end_turn";
    return true;
  }
  healTeam() {
    let healed = 0;
    for (const e of board(this.s.players[this.s.current])) {
      healed += e.damageCounters;
      e.damageCounters = 0;
    }
    return healed;
  }
  returnSourceWithAttachments() {
    const s = this.s,
      seat = s.current,
      p = s.players[seat],
      e = p.active;
    if (!e) return 0;
    const attachments = e.attachments.map((a) => a.card);
    e.attachments = [];
    p.hand.push(...attachments);
    this.remove(seat, e, "hand");
    return 1;
  }
  heal() {
    this.s.players[this.s.current].active!.damageCounters = 0;
  }
  attachmentEffect(n: Extract<EffectNode, { kind: "attach_discard" | "detach" }>) {
    const s = this.s,
      p = s.players[s.current],
      e = board(p)[n.target];
    if (!e) return 0;
    if (n.kind === "detach") {
      if (!e.attachments[n.index]) return 0;
      this.detach(e, n.index);
    } else {
      const card = p.discard[n.index];
      if (!card || !canAttachEnergy(s, e, definition(s, card), "discard")) return 0;
      s.progress.delayed = s.progress.delayed.filter((x) => x.card !== card);
      p.discard.splice(n.index, 1);
      this.bind(card, e, "discard");
    }
    return 1;
  }
  nextTurn() {
    return this.s.extraTurnQueue.shift() ?? other(this.s.current);
  }
  condition(seat: SeatId, spec: ConditionSpec) {
    const s = this.s,
      e = s.players[seat].active!;
    if (
      pokemon(s, e).immuneConditions ||
      (this.isPokemonAbility() && protectsFromAbility(s, e, s.current)) ||
      (s.window === "A5" &&
        seat !== s.current &&
        (protectedTarget(s, e) ||
          e.protections?.preventAttackEffects ||
          pokemon(s, e).protections?.preventAttackEffects))
    )
      return;
    e.conditions = applyCondition(
      e.conditions,
      spec,
      {
        id: "condition:" + s.nextConditionSeq++,
        source: s.stack.at(-1)?.frameId ?? "rule",
      },
      s.current,
      s.players[s.current].personalTurns,
    );
  }
  counters(seat: SeatId, count: number) {
    const s = this.s,
      e = s.players[seat].active!;
    e.damageCounters += count;
    s.events.push({ type: "damageCountersPlaced", seat, target: e.id, count });
  }

  pause(task: Task) {
    this.s.progress.task = task;
    this.s.next = { type: "auto_continue" };
  }
  request(task: Task) {
    this.s.progress.task = task;
    if (task.kind === "rps") this.ask("rps", ["A", "B"]);
    else if (task.kind === "damage_target") this.ask("select_target", [this.s.current]);
    else this.ask("resolve", [actor(this.s, task)]);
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
  survive() {
    while (this.s.progress.hit) {
      if (this.resolveSurvival()) return true;
    }
    return false;
  }
  private resolveSurvival() {
    const s = this.s,
      seat = other(s.current),
      hit = s.progress.hit,
      e = board(s.players[seat]).find((x) => x.id === hit?.target);
    const previous = s.progress.earlierHits?.pop();
    if (previous) s.progress.hit = previous;
    else delete s.progress.hit;
    if (!s.progress.earlierHits?.length) delete s.progress.earlierHits;
    if (!e || !hit?.lethal || hit.target !== e.id || remainingHP(s, e) > 0) return false;
    const guard = s.progress.locks.survival;
    const tool = effectiveTools(s, e).find((a) => definition(s, a.card).survivalTool);
    const protectedHit =
      guard?.target === e.id &&
      guard.turn === s.players[s.current].personalTurns &&
      guard.seat === s.current;
    const native = hit.full && has(s, e, "survive");
    if (protectedHit) delete s.progress.locks.survival;
    if (!native && !protectedHit && !(hit.full && tool)) {
      const attacker = s.players[s.current].active;
      if (e === s.players[seat].active && attacker && attacker.id === s.progress.strike?.user) {
        for (const ability of queryEffectiveAbilities(s, e)) {
          if (ability.knockoutCounters && !protectsFromAbility(s, attacker, seat))
            this.countersOn(s.current, attacker, ability.knockoutCounters);
        }
      }
      return false;
    }
    e.damageCounters = queryEffectiveMaxHP(s, e) / 10 - 1;
    s.events.push({
      type: "survival",
      target: e.id,
      via: native ? "ability" : protectedHit ? "protection" : "tool",
      remaining: remainingHP(s, e),
    });
    if (!native && !protectedHit && tool) {
      if (s.config.rules.granular) {
        this.pause({ kind: "survive", seat, target: e.id, tool: tool.id });
        return true;
      }
      this.detach(e, e.attachments.indexOf(tool));
    }
    return false;
  }
  private checkupFlip(purpose: "burn" | "sleep", count: number, index: number) {
    const s = this.s;
    if (!index) this.beginCoins({ kind: "coins", count });
    const group = s.progress.coins.at(-1)!,
      cursor = s.random.cursor,
      raw = this.rawFlip(purpose);
    group.rounds[0]!.flips.push({ cursor, raw, adopted: raw });
    return raw;
  }
  checkup(
    t: Extract<Task, { kind: "checkup" }> = {
      kind: "checkup",
      step: 1,
      index: 0,
      flips: [],
      unawakened: [],
    },
  ) {
    const s = this.s,
      stadium = s.stadium && definition(s, s.stadium.card);
    if (t.step === 1 && this.interrupt(t)) return true;
    while (t.step <= 5) {
      const step = t.step;
      if (step === 5 && t.index === 0) {
        this.sleepFollowups(t.unawakened);
        this.checkupAbilityCounters();
        t.index = 2;
      }
      if (t.index === 2) {
        s.events.push({ type: "checkup", step, unawakened: [...t.unawakened] });
        t.index = 0;
        t.step++;
        if (step === 4 && t.unawakened.length && s.config.rules.granular) {
          this.pause(t);
          return true;
        }
        continue;
      }
      const seat = t.index === 0 ? s.current : other(s.current),
        rival = other(seat),
        e = s.players[seat].active!,
        c = e.conditions,
        x = c.exclusive;
      if (step === 1 && c.poison) this.counters(seat, c.poison.counters);
      if (step === 2 && c.burn) {
        if (!t.flips.length) {
          this.counters(seat, c.burn.counters);
          t.flips.push(this.checkupFlip("burn", 1, 0));
          t.instance = c.burn.id;
          if (s.config.rules.granular) {
            this.pause(t);
            return true;
          }
        }
        if (t.instance === c.burn.id) {
          const heads = t.flips[0]!,
            blocked = !!(
              stadium?.burnLock ||
              field(s, rival, "burn_lock") ||
              e.protections?.blockBurnCure ||
              pokemon(s, e).protections?.blockBurnCure
            );
          s.events.push({
            type: "burnCheck",
            target: e.id,
            turn: s.turn,
            instance: c.burn.id,
            heads,
            blocked,
            cured: heads && !blocked,
          });
          if (heads && !blocked) c.burn = null;
        }
      }
      if (step === 3 && x?.kind === "sleep" && (!t.instance || t.instance === x.id)) {
        t.instance = x.id;
        const double = stadium?.forest || has(s, e, "double_sleep"),
          count = Math.max(x.coinsRequired, double ? 2 : 1);
        while (t.flips.length < count) {
          t.flips.push(this.checkupFlip("sleep", count, t.flips.length));
          if (s.config.rules.granular && t.flips.length < count) {
            this.pause(t);
            return true;
          }
        }
        const required = Math.max(x.headsRequired, double ? 2 : 1),
          awake = t.flips.filter(Boolean).length >= required;
        s.events.push({
          type: "sleepCheck",
          turn: s.turn,
          target: e.id,
          instance: x.id,
          flips: [...t.flips],
          count,
          required,
          awake,
        });
        if (awake) c.exclusive = null;
        else t.unawakened.push(e.id);
      }
      if (step === 4 && seat === s.current && x?.kind === "paralysis") c.exclusive = null;
      t.index++;
      t.flips = [];
      delete t.instance;
    }
    return false;
  }
  private checkupAbilityCounters() {
    const s = this.s;
    const hosts = [s.current, other(s.current)].flatMap((seat) =>
      board(s.players[seat]).map((e) => ({
        seat,
        e,
        name: pokemon(s, e).name,
        abilities: queryEffectiveAbilities(s, e),
      })),
    );
    for (const source of hosts) {
      if (!source.abilities.some((a) => a.rule === "checkup_counters_on_abilities")) continue;
      for (const host of hosts) {
        if (
          host.abilities.length &&
          host.name !== source.name &&
          !protectsFromAbility(s, host.e, source.seat)
        )
          this.countersOn(host.seat, host.e, 1);
      }
    }
  }
  private sleepFollowups(unawakened: InPlayEntityId[]) {
    const s = this.s;
    const effects = [s.current, other(s.current)].flatMap((seat) => {
      const e = s.players[seat].active!,
        x = e.conditions.exclusive;
      if (!unawakened.includes(e.id) || x?.kind !== "sleep") return [];
      return [
        {
          seat,
          e,
          instance: x.id,
          heal: has(s, e, "sleep_heal"),
          nightmare: has(s, e, "nightmare"),
        },
      ];
    });
    if (effects.some((a) => a.heal && effects.some((b) => a.seat !== b.seat && b.nightmare)))
      throw new Unresolved("checkup follow-up order");
    for (const { seat, e, instance, heal, nightmare } of effects) {
      const fact = { type: "sleepFollowup", turn: s.turn, instance, target: e.id } as const;
      if (heal) {
        s.events.push({ ...fact, effect: "heal" });
        e.damageCounters = 0;
      }
      if (nightmare) {
        s.events.push({ ...fact, effect: "nightmare" });
        this.counters(other(seat), 6);
      }
    }
  }
  lock(kind: "trainer" | "protection" | "survival" | "tails" | "hand" | "trainer_hand") {
    const s = this.s,
      seat = other(s.current);
    s.progress.locks[kind] = {
      seat,
      turn: s.players[seat].personalTurns + 1,
      ...(kind === "trainer" || kind === "tails" || kind === "hand" || kind === "trainer_hand"
        ? {}
        : { target: s.players[s.current].active!.id }),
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
  interrupt(task: Task) {
    if (!this.capacity()) return false;
    this.s.progress.interrupted = task;
    return true;
  }
  restoreTask() {
    const g = this.s.progress;
    g.task = g.interrupted!;
    delete g.interrupted;
  }
  forced() {
    const s = this.s,
      t = s.progress.locks.tails;
    if (s.window === "C" || t?.seat !== s.current || s.players[s.current].personalTurns !== t.turn)
      return false;
    delete s.progress.locks.tails;
    return true;
  }
  beginCoins(n: Extract<EffectNode, { kind: "coins" }>) {
    const groups = this.s.progress.coins;
    groups.push({
      source: this.s.window.startsWith("A")
        ? "attack"
        : this.s.window === "C"
          ? "checkup"
          : "trainer",
      groupId: "group-" + groups.length,
      count: n.count,
      ...(n.offerAfter ? { offerAfter: n.offerAfter } : {}),
      rounds: [{ flips: [], invalidated: false }],
      activeRoundIndex: 0,
      ...(this.s.window !== "C" &&
      (n.designated !== undefined || this.s.progress.designated !== undefined)
        ? {
            designation: n.designated ?? this.s.progress.designated!,
            designatedFirstHeads: n.designated ?? this.s.progress.designated!,
          }
        : {}),
      ...(n.forced === undefined ? {} : { forcedOutcome: n.forced }),
    });
    delete this.s.progress.designated;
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
    while (round.flips.length < g.count) {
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
      seat: s.current,
      flips: round.flips.map((f) => f.adopted),
      ...(source ? { source } : {}),
    });
    return true;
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
  placeOnBench(seat: SeatId, card: CardInstanceId) {
    const s = this.s;
    s.players[seat].bench.push({
      id: ("entity:" + card + ":" + s.commitVersion) as InPlayEntityId,
      layers: [{ id: ("form:" + card) as FormId, card, cards: [card], role: "pokemon" }],
      attachments: [],
      statuses: [],
      conditions: healthy(),
      damageCounters: 0,
      enteredPlayTurn: s.turn,
      evolutionEligibleTurn: s.turn,
      lastEvolvedTurn: null,
      formGeneration: 1,
    });
    s.events.push({ type: "play", seat, card });
  }
  prizeWindow(index?: number, dream = false) {
    const s = this.s;
    while (s.staging.length) {
      const child = !!s.progress.bonusDepth;
      const batch = child ? s.staging.slice(0, 1) : s.staging;
      const finishChild = () => {
        if (child && !--s.progress.bonusDepth!) delete s.progress.bonusDepth;
      };
      const seat = s.staging[0]!.owner,
        p = s.players[seat],
        room = p.bench.length < queryEffectiveBenchLimit(s, seat);
      if (dream) {
        if (index && room) {
          const id = dreamCandidates(s, seat)[index - 1]!;
          p.deck.splice(p.deck.indexOf(id), 1);
          this.placeOnBench(seat, id);
        }
        delete s.progress.concealed;
        this.shuffleDeck(seat);
        this.send([s.staging.shift()!.card]);
        finishChild();
        dream = false;
        index = undefined;
        continue;
      }
      if (index === undefined && room && batch.some((x) => prizeOpportunity(s, x.card))) {
        this.request({ kind: "h" });
        return true;
      }
      const item = s.staging.splice(index ? index - 1 : 0, 1)[0]!,
        effect = prizeOpportunity(s, item.card);
      if (!index || effect !== "dream") finishChild();
      if (!index || !effect || !room) p.hand.push(item.card);
      else if (effect === "dream") {
        s.staging.unshift(item);
        this.request({ kind: "dream" });
        return true;
      } else {
        if (effect === "coin" && !p.prizes.some((x) => x.card))
          throw new Unresolved("bonus coin without prizes");
        delete s.progress.concealed;
        this.placeOnBench(seat, item.card);
        if ((effect === "bonus" || this.flip("bonus-prize")) && p.prizes.some((x) => x.card)) {
          const due = { seat, knockoutId: s.events.length };
          s.events.push({ type: "bonusPrize", ...due });
          s.pendingPrizes.unshift(due);
          this.capPrizes();
          this.ask("prize", [seat]);
          return true;
        }
      }
      index = undefined;
    }
    delete s.progress.concealed;
    return false;
  }
  requireEnd(required: boolean) {
    if (required) this.s.progress.endTurn = true;
  }
  clearPoison() {
    this.s.players[this.s.current].active!.conditions.poison = null;
  }
  releaseBorrow() {
    delete this.s.progress.borrowed;
  }
  returnBench() {
    const s = this.s,
      p = s.players[s.current],
      e = p.bench.shift();
    if (e) p.hand.push(...e.layers.flatMap((l) => l.cards), ...e.attachments.map((a) => a.card));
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
      if (!s.players[s.current].discard.includes(card)) {
        this.complete({ actualCount: 0, executed: false, visibleChange: true, blocked: true });
        return;
      }
    }
    const d = definition(s, card),
      text = t.from === "rival_hand" ? rewritten(s, other(s.current), d) : d;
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
  countersOn(seat: SeatId, e: InPlayEntityRecord, count: number) {
    e.damageCounters += count;
    this.s.events.push({ type: "damageCountersPlaced", seat, target: e.id, count });
  }
  flipPrize(slot: number) {
    const item = this.s.players[this.s.current].prizes[slot]!;
    if (!item.card || item.faceUp) throw Error("expected a face-down prize");
    item.faceUp = true;
    this.s.events.push({ type: "prizeFaceUp", seat: this.s.current, slot, card: item.card });
    this.reveal([item.card]);
    return item.card;
  }
  markBurstPrize(slot: number) {
    const s = this.s,
      p = s.players[s.current],
      item = p.prizes[slot]!,
      card = item.card!;
    if (!item.faceUp) s.events.push({ type: "prizeFaceUp", seat: s.current, slot, card });
    item.faceUp = true;
    this.reveal([card]);
    const f = s.stack.at(-1)!;
    f.burstPrize = card;
    if (board(p).some((host) => canAttachEnergy(s, host, definition(s, card), "discard")))
      return true;
    this.finishBurstPrize();
    return false;
  }
  finishBurstPrize(target?: number) {
    const s = this.s,
      p = s.players[s.current],
      card = s.stack.at(-1)!.burstPrize!;
    delete s.stack.at(-1)!.burstPrize;
    const slot = p.prizes.find((x) => x.card === card)!;
    s.events.push({ type: "prizeDiscarded", seat: s.current, slot: slot.slot, card });
    slot.card = null;
    delete slot.faceUp;
    if (target === undefined) this.send([card]);
    else this.bind(card, board(p)[target]!, "prizes");
  }
  removeBoardEnergy(cards: CardInstanceId[], lost: boolean) {
    for (const host of board(this.s.players[this.s.current]))
      for (const card of cards) {
        const index = host.attachments.findIndex((a) => a.card === card);
        if (index >= 0) this.detach(host, index, lost);
      }
  }
  healBench(indices: number[]) {
    const p = this.s.players[this.s.current];
    for (const i of indices) p.bench[i]!.damageCounters = 0;
  }
  exchangePrize(index: number) {
    const s = this.s,
      seat = s.current,
      p = s.players[seat],
      frame = s.stack.at(-1)!;
    const slots = p.prizes.filter((x) => x.card);
    const staged = s.staging.find(
      (x) => x.purpose === "in_use_trainer" && x.frameId === frame.frameId,
    );
    if (!staged || frame.sourceCards.length !== 1 || frame.stepIndex !== frame.nodes.length - 1)
      throw new Unresolved("prize exchange requires a single staged source");
    const slot = slots[index],
      card = slot?.card;
    if (slot && card) {
      if (!isBasic(definition(s, card))) throw Error("invalid Prize selection");
      this.reveal([card]);
      s.staging.splice(s.staging.indexOf(staged), 1);
      slot.card = staged.card;
      p.hand.push(card);
    }
    const cards = slots.map((x) => x.card!);
    const randomIndex = s.random.records.length;
    s.random = shuffle(s.random, "shuffle-prizes-" + seat, slots.length);
    const order = s.random.records[randomIndex]!.result as number[];
    slots.forEach((x, i) => {
      delete x.faceUp;
      x.card = cards[order[i]!]!;
    });
    // Only the reveal above is public. The permutation and replacement slot are verifier evidence.
    s.events.push({
      type: "prizesShuffled",
      seat,
      slots: slots.map((x) => x.slot),
      randomIndex,
      ...(slot && card ? { exchange: { slot: slot.slot, card, source: staged.card } } : {}),
    });
  }
  swapPrizes(i: number, j: number) {
    const s = this.s,
      seat = s.current,
      p = s.players[seat];
    if (!p.prizes[i]?.card || !p.prizes[j]?.card) return;
    const a = p.prizes[i]!,
      b = p.prizes[j]!;
    this.reveal([a.card!]);
    [a.card, b.card] = [b.card, a.card];
    const faceA = a.faceUp,
      faceB = b.faceUp;
    delete a.faceUp;
    delete b.faceUp;
    if (faceA) b.faceUp = true;
    if (faceB) a.faceUp = true;
    s.events.push({ type: "prizeSwap", seat, i, j });
  }
  resetPrizes(restore: boolean) {
    const s = this.s,
      seat = s.current,
      p = s.players[seat];
    if (restore) {
      const reset = s.progress.reset;
      if (reset) {
        p.prizes = reset.cards.map((card, slot) => ({
          card,
          slot,
          ...(p.prizes[slot]?.faceUp ? { faceUp: true as const } : {}),
        }));
        delete s.progress.reset;
      }
    } else if (p.prizes.every((x) => x.card)) {
      s.progress.reset = { seat, cards: p.prizes.map((x) => x.card!) };
      for (const x of p.prizes) x.card = null;
    }
  }
  acceptNamedTrigger(group: string) {
    this.s.players[this.s.current].namedAbilityUsed.push(group);
  }
  selectMovingEnergy(card: CardInstanceId) {
    this.s.stack.at(-1)!.movingEnergy = card;
  }
  moveBasicEnergy(target: number, attribute?: EnergyAttributeCode) {
    const s = this.s,
      f = s.stack.at(-1)!,
      hosts = board(s.players[f.controller]);
    const choice = movableBasicEnergy(s, f.controller, attribute).find(
      (a) => a.card === f.movingEnergy,
    );
    if (!choice || !hosts[target] || choice.host === target)
      throw Error("invalid basic energy move");
    const from = hosts[choice.host]!,
      to = hosts[target]!;
    from.attachments.splice(
      from.attachments.findIndex((a) => a.card === choice.card),
      1,
    );
    s.modifiers = s.modifiers.filter((x) => x.sourceCardId !== choice.card);
    this.bind(choice.card, to, "attachment");
    delete f.movingEnergy;
    return { selectedCards: [choice.card], selectedTargets: [from.id, to.id] };
  }
  transfer() {
    const s = this.s,
      p = s.players[s.current],
      e = p.active!,
      b = p.bench[0],
      i = e.attachments.findIndex((a) => a.role.endsWith("energy"));
    if (!b || i < 0) return;
    const a = e.attachments.splice(i, 1)[0]!;
    s.modifiers = s.modifiers.filter((x) => x.sourceCardId !== a.card);
    this.bind(a.card, b, "attachment");
  }
  returnOpponent() {
    const p = this.s.players[other(this.s.current)],
      e = p.active!;
    if (this.s.window === "A5" && protectedTarget(this.s, e)) return;
    p.hand.push(...e.layers.flatMap((l) => l.cards), ...e.attachments.map((a) => a.card));
    p.active = null;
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
