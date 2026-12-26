import { ZoneMutation } from "./zones.js";
import { ensureResolved, protectedTarget, has, field } from "../../modifiers/rules.js";
import { other, type SeatId } from "../../domain/content.js";
import type { CardInstanceId, InPlayEntityId, FormId } from "../../domain/identity.js";
import type { InPlayEntityRecord, Position } from "../../state/model.js";
import type { EffectNode } from "../../resolution/frame.js";
import { definition, pokemon, board, handRefs, top } from "../../state/queries.js";
import { meetsDeckRequirements } from "../../legality/deck-requirements.js";
import { healthy } from "../../conditions/index.js";
import type { Trigger } from "../../triggers/queue.js";
import {
  queryEffectiveAbilities,
  protectsFromAbility,
  live,
  suppressed,
  canAttachEnergy,
  overflows,
} from "../../modifiers/index.js";

export function newEntity(
  s: Position,
  card: CardInstanceId,
  cards = [card],
  formId = "form:" + card,
): InPlayEntityRecord {
  return {
    id: ("entity:" + card + ":" + s.commitVersion) as InPlayEntityId,
    layers: [{ id: formId as FormId, card, cards, role: "pokemon" }],
    attachments: [],
    conditions: healthy(),
    damageCounters: 0,
    enteredPlayTurn: s.turn,
    evolutionEligibleTurn: s.turn,
    movedToActiveTurn: null,
    lastEvolvedTurn: null,
    formGeneration: 1,
  };
}

export abstract class BoardMutation extends ZoneMutation {
  abstract clear(e: InPlayEntityRecord): void;
  abstract detach(e: InPlayEntityRecord, i: number, lost?: boolean): void;
  abstract trigger(
    e: InPlayEntityRecord,
    card: CardInstanceId,
    type: Trigger["type"],
    originZone: Trigger["originZone"],
  ): void;
  place(seat: SeatId, bench: string[], active?: string) {
    const s = this.s,
      p = s.players[seat],
      refs = handRefs(s, seat),
      hand = p.hand;
    const entity = (ref: string): InPlayEntityRecord => {
      const card = hand[refs.indexOf(ref)]!;
      if (s.window === "M") this.emit({ type: "handPlayed", seat, card });
      this.emit({ type: "play", seat, card });
      return newEntity(s, card, [card], "form:" + card + ":" + s.commitVersion);
    };
    if (active) {
      p.active = entity(active);
      const cards = p.deck.splice(0, 6);
      this.emit({ type: "prizesPlaced", seat, cards });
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

  protected evolve(e: InPlayEntityRecord, card: CardInstanceId, from: "hand" | "deck") {
    const s = this.s,
      seat = this.effectSeat,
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
    s.stats.evolutions++;
    this.trigger(e, card, "evolved", from);
    if (from === "hand") {
      const effects = queryEffectiveAbilities(s, e).flatMap((a) =>
        a.activation?.trigger === "hand_evolution" &&
        meetsDeckRequirements(s, seat, a.activation.effect) &&
        (p.deck.length ||
          !a.activation.effect.some(
            (n) =>
              n.kind === "optional" &&
              n.nodes.some((x) => x.kind === "search_deck" || x.kind === "attach_deck_energy"),
          ))
          ? a.activation.effect
          : [],
      );
      if (effects.length) this.pushFrame(effects, [card], "M");
    }
    if (sac && before.poison && p.active === e && has(s, e, "gas"))
      this.pushFrame([{ kind: "optional", nodes: [{ kind: "clear_poison" }] }], [card], "M");
  }

  devolve(e: InPlayEntityRecord, to: "hand" | "discard" | "deck" = "hand") {
    if (
      e.layers.length < 2 ||
      (this.s.window === "A5" && protectedTarget(this.s, e)) ||
      (this.isPokemonAbility() && protectsFromAbility(this.s, e, this.effectSeat))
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

  selectEvolution(cards: CardInstanceId[], kind: "evolve_bench" | "evolve_from_deck") {
    const s = this.s,
      p = s.players[this.effectSeat],
      f = s.stack.at(-1)!;
    if (!f.stepState && kind === "evolve_bench") {
      f.stepState = {
        kind,
        targets: cards.map((id) => p.bench.find((e) => top(e) === id)!.id),
        choices: [],
      };
      return;
    }
    // Reserve each selection privately. A skipped search is a choice too.
    const plan = f.stepState;
    if (plan?.kind !== kind) throw Error("missing evolution plan");
    const { targets, choices } = plan;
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
    delete f.stepState;
    return { selectedCards: chosen, selectedTargets: targets };
  }

  planEvolution(index: number | number[]) {
    const s = this.s,
      p = s.players[this.effectSeat],
      f = s.stack.at(-1)!;
    f.stepState = {
      kind: "evolve_from_deck",
      targets: (Array.isArray(index) ? index : [index]).map((i) => board(p)[i]!.id),
      choices: [],
    };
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
    this.activate(seat, true);
    p.bench[bench] = active;
    ensureResolved(s);
    this.emit({
      type: "retreat",
      seat,
      discard: discard.filter((id) => p.discard.includes(id)),
    });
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
      this.emit({ type: "effectBlocked", seat, target: e.id, count: 1 });
      return false;
    }
    this.clear(active);
    p.bench[index] = active;
    p.active = bench;
    this.activate(seat, true);
    ensureResolved(s);
    this.emit({ type: "switched", seat });
    if (healOutgoing)
      active.damageCounters = Math.max(0, active.damageCounters - healOutgoing / 10);
    return true;
  }

  remove(
    seat: SeatId,
    e: InPlayEntityRecord,
    destination: "discard" | "hand" | "deck" | "lost_zone" = "discard",
    keepAttachments = false,
  ) {
    const p = this.s.players[seat];
    const attachments = e.attachments.map((a) => a.card);
    if (destination !== "deck" && !(destination === "hand" && keepAttachments))
      this.send(attachments, e);
    // The Pokémon consists of its form layers. Attached cards keep their current
    // roles for discard replacements, even when printed as Pokémon.
    const forms = e.layers.flatMap((l) => l.cards);
    if (destination === "hand") {
      if (keepAttachments) {
        forms.push(...attachments);
        e.attachments = [];
      }
      p.hand.push(...forms);
      for (const card of forms) this.emit({ type: "returned", seat, card });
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
    const host = t.host && board(p).find((e) => e.id === t.host)!;
    for (const i of [...indices].sort((a, b) => b - a)) {
      if (t.host) this.detach(host!, i);
      else this.remove(t.seat, p.bench[i]!);
    }
  }

  returnBench() {
    const s = this.s,
      p = s.players[this.effectSeat],
      e = p.bench.shift();
    if (e) p.hand.push(...e.layers.flatMap((l) => l.cards), ...e.attachments.map((a) => a.card));
  }

  returnOpponent() {
    const p = this.s.players[other(this.effectSeat)],
      e = p.active!;
    if (this.s.window === "A5" && protectedTarget(this.s, e)) return;
    p.hand.push(...e.layers.flatMap((l) => l.cards), ...e.attachments.map((a) => a.card));
    p.active = null;
  }

  returnSourceWithAttachments() {
    const s = this.s,
      seat = this.effectSeat,
      p = s.players[seat],
      e = p.active;
    if (!e) return 0;
    const attachments = e.attachments.map((a) => a.card);
    e.attachments = [];
    p.hand.push(...attachments);
    this.remove(seat, e, "hand");
    return 1;
  }

  activate(seat: SeatId, moved = false) {
    if (moved) this.s.players[seat].active!.movedToActiveTurn = this.s.turn;
    this.s.progress.activeSince[seat] = ++this.s.transitionSeq;
    this.emit({ type: "activation", seat });
  }

  promote(seat: SeatId, i: number) {
    const p = this.s.players[seat];
    p.active = p.bench.splice(i, 1)[0]!;
    this.activate(seat, true);
    ensureResolved(this.s);
    this.emit({ type: "promote", seat, card: top(p.active) });
  }

  override placeOnBench(seat: SeatId, card: CardInstanceId) {
    const s = this.s;
    s.players[seat].bench.push(newEntity(s, card));
    this.emit({ type: "play", seat, card });
  }
}
