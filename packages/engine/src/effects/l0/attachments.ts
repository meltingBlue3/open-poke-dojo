import { BoardMutation, newEntity } from "./board.js";
import type { CardInstanceId, EnergyAttributeCode, AttachmentId } from "../../domain/identity.js";
import { clone, type InPlayEntityRecord, type Action } from "../../state/model.js";
import type { EffectNode } from "../../resolution/frame.js";
import { definition, board, handRefs, top, pokemon } from "../../state/queries.js";
import { movableBasicEnergy } from "../../choices/filters.js";
import type { Trigger } from "../../triggers/queue.js";
import {
  effectiveTools,
  queryEffectiveAbilities,
  canAttachEnergy,
  live,
  suppressed,
} from "../../modifiers/index.js";

function hpBonusFilter(d: ReturnType<typeof definition>) {
  const basic = d.hpBonusBasicOnly,
    pokemonType = d.energyProfile?.hpBonusAttribute;
  if (!basic && !pokemonType) return {};
  return { filter: { ...(basic ? { basic: true } : {}), ...(pokemonType ? { pokemonType } : {}) } };
}

export abstract class AttachmentMutation extends BoardMutation {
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

  bind(card: CardInstanceId, e: InPlayEntityRecord, originZone: Trigger["originZone"]) {
    const s = this.s,
      d = definition(s, card);
    const { damageOutAttribute: pokemonType, damageOutActiveOnly: opponentActiveOnly } =
      d.energyProfile ?? {};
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
    const special = d.category === "energy" && !d.basic;
    const damageFilter = {
      ...(pokemonType ? { pokemonType } : {}),
      ...(opponentActiveOnly ? { opponentActiveOnly } : {}),
    };
    for (const [id, kind, value, extra] of [
      [
        "hp",
        "max_hp",
        d.hpBonus,
        { ...hpBonusFilter(d), ...(special ? { specialText: true } : {}) },
      ],
      [
        "damage",
        "damage_out",
        d.damageOut,
        {
          specialText: special,
          ...(pokemonType || opponentActiveOnly ? { filter: damageFilter } : {}),
        },
      ],
    ] as const)
      if (value) s.modifiers.push({ ...common, id: id + ":" + card, kind, value, ...extra });
    this.trigger(e, card, "attached", originZone);
  }

  override detach(
    e: InPlayEntityRecord,
    i: number,
    lost = false,
    destination: "discard" | "deck_top" = "discard",
  ) {
    const a = e.attachments[i];
    if (!a) return;
    const s = this.s,
      event = s.events.length;
    if (destination === "deck_top") {
      const seat = s.instances[a.card]!.owner;
      s.players[seat].deck.unshift(a.card);
      s.players[seat].deckEpoch++;
      s.events.push({ type: "attachmentDeckTop", seat, card: a.card });
    } else {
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
    }
    e.attachments.splice(i, 1);
    this.s.modifiers = this.s.modifiers.filter((m) => live(this.s, m));
  }

  // Reserve the hand sources until the discard cost is paid. A capture search
  // follows attachment, and only happens for cards actually played from hand.
  protected handEnergyFrame(cards: CardInstanceId[], host: InPlayEntityRecord) {
    const s = this.s;
    const profiles = cards.map((card) => definition(s, card).energyProfile);
    const cost = profiles.filter((p) => p?.text === "aurora").length;
    const captures = suppressed(s, host) ? 0 : profiles.filter((p) => p?.text === "capture").length;
    if (!cost && !captures && !profiles.some((p) => p?.onHandAttach)) return false;
    const nodes: EffectNode[] = [];
    if (cost) nodes.push({ kind: "pay_discard_cost", count: cost });
    nodes.push({ kind: "attach_hand_energy" });
    for (let i = 0; i < captures; i++) nodes.push({ kind: "capture_search" });
    this.pushFrame(nodes, cards, "M", host.id);
    return true;
  }

  finishHandEnergy() {
    const s = this.s,
      p = s.players[this.effectSeat],
      f = s.stack.at(-1)!;
    const host = board(p).find((e) => e.id === f.iterationTarget)!;
    const cards = f.sourceCards;
    if (!host || cards.some((card) => !p.hand.includes(card)))
      throw Error("hand energy left its source");
    p.hand = p.hand.filter((card) => !cards.includes(card));
    p.epoch++;
    p.attached = true;
    if (cards.length > 1) {
      s.events.push({ type: "attach", seat: this.effectSeat, card: cards[0]! });
      s.events.push({
        type: "attachBatch",
        seat: this.effectSeat,
        target: host.id,
        members: cards,
      });
    }
    for (const card of cards) this.bind(card, host, "hand");
    if (cards.length === 1)
      s.events.push({ type: "attach", seat: this.effectSeat, card: cards[0]! });
    if (!suppressed(s, host)) {
      const effects = cards.flatMap((card) => {
        const spec = definition(s, card).energyProfile?.onHandAttach;
        return spec && (!spec.hostAttribute || spec.hostAttribute === pokemon(s, host).attribute)
          ? spec.effect
          : [];
      });
      f.nodes.splice(f.stepIndex + 1, 0, ...clone(effects));
    }
    return cards.length;
  }

  prepareEnergy(cards: CardInstanceId[], kind: "attach_deck_energy" | "attach_effect_energy") {
    this.s.stack.at(-1)!.stepState = { kind, cards, next: 0 };
  }

  attachNextEnergy(index: number, sameHost = false, zone: "deck" | "hand" | "discard" = "deck") {
    const f = this.s.stack.at(-1)!;
    const plan = f.stepState;
    if (plan?.kind !== (zone === "deck" ? "attach_deck_energy" : "attach_effect_energy"))
      throw Error(zone === "deck" ? "missing deck energy plan" : "missing effect energy plan");
    do {
      this.attachEffectEnergy(plan.cards[plan.next++]!, index, zone);
    } while (sameHost && plan.next < plan.cards.length);
    if (plan.next < plan.cards.length) return;
    delete f.stepState;
    return plan.cards;
  }

  attachEffectEnergy(card: CardInstanceId, index: number, zone: "deck" | "hand" | "discard") {
    const s = this.s,
      p = s.players[this.effectSeat],
      host = board(p)[index]!;
    const pos = p[zone].indexOf(card);
    if (pos < 0 || !host)
      throw Error(
        zone === "deck" ? "selected energy left deck" : "selected Energy left source zone",
      );
    p[zone].splice(pos, 1);
    if (zone === "hand") {
      p.epoch++;
      s.events.push({ type: "handPlayed", seat: this.effectSeat, card });
    } else if (zone === "discard")
      s.progress.delayed = s.progress.delayed.filter((x) => x.card !== card);
    this.bind(card, host, zone);
  }

  attachNextEffectEnergy(index: number, zone: "hand" | "discard", sameHost = false) {
    return this.attachNextEnergy(index, sameHost, zone);
  }

  removeBoardEnergy(cards: CardInstanceId[], lost: boolean) {
    for (const host of board(this.s.players[this.effectSeat]))
      for (const card of cards) {
        const index = host.attachments.findIndex((a) => a.card === card);
        if (index >= 0) this.detach(host, index, lost);
      }
  }

  selectMovingEnergy(card: CardInstanceId) {
    this.s.stack.at(-1)!.stepState = { kind: "move_basic_energy", movingEnergy: card };
  }

  moveBasicEnergy(target: number, attribute?: EnergyAttributeCode) {
    const s = this.s,
      f = s.stack.at(-1)!,
      hosts = board(s.players[f.controller]);
    const card = f.stepState?.kind === "move_basic_energy" ? f.stepState.movingEnergy : undefined;
    const choice = movableBasicEnergy(s, f.controller, attribute).find((a) => a.card === card);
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
    delete f.stepState;
    return { selectedCards: [choice.card], selectedTargets: [from.id, to.id] };
  }

  transfer() {
    const s = this.s,
      p = s.players[this.effectSeat],
      e = p.active!,
      b = p.bench[0],
      i = e.attachments.findIndex((a) => a.role.endsWith("energy"));
    if (!b || i < 0) return;
    const a = e.attachments.splice(i, 1)[0]!;
    s.modifiers = s.modifiers.filter((x) => x.sourceCardId !== a.card);
    this.bind(a.card, b, "attachment");
  }

  discardExpiringTools() {
    const s = this.s;
    for (const host of board(s.players[s.current]))
      for (const tool of effectiveTools(s, host))
        if (definition(s, tool.card).discardAtTurnEnd)
          this.detach(host, host.attachments.indexOf(tool));
  }

  attachmentEffect(n: Extract<EffectNode, { kind: "attach_discard" | "detach" }>) {
    const s = this.s,
      p = s.players[this.effectSeat],
      e = board(p)[n.target];
    if (!e) return 0;
    if (n.kind === "detach") {
      if (!e.attachments[n.index]) return 0;
      this.detach(e, n.index);
    } else {
      const card = p.discard[n.index];
      if (!card || !canAttachEnergy(s, e, definition(s, card), "discard")) return 0;
      this.attachEffectEnergy(card, n.target, "discard");
    }
    return 1;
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
      p.bench.push(newEntity(s, card, cards));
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
    if (a.kind === "ability") return this.useAbility(a);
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
        const outgoing = definition(s, s.stadium.card);
        if (
          outgoing.stadiumRule === "expand" ||
          outgoing.staticModifiers?.some(
            (m) => m.kind === "bench_limit" && m.limit > s.config.rules.benchSize,
          )
        )
          s.overflowFirst = s.stadium.owner;
        const alsoDiscardIncoming = outgoing.stadiumRule === "discard_replacing_stadium";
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

  private useAbility(a: Extract<Action, { kind: "ability" }>) {
    const s = this.s,
      p = s.players[s.current];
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
    else this.pushFrame([{ kind: "search_deck", max: 1 }, { kind: "shuffle_deck" }], [source], "M");
  }
}
