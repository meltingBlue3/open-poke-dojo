import {
  board,
  pokemon,
  type EnergyAttributeCode,
  type ConditionSpec,
  definition,
  other,
  type AttachmentRecord,
  type CardDefinition,
  type CardInstanceId,
  type InPlayEntityId,
  type CardScript,
  type EffectNode,
  type RuleContext,
  type ScriptState,
  type SeatId,
} from "@open-poke-dojo/engine";

export function makeRetaliationCountersScript(o: {
  id: string;
  counters: number;
  activeOnly: boolean;
}): CardScript {
  return {
    id: o.id,
    didTakeAttackDamage: ({ s, seat, host, target, damage }) =>
      damage > 0 && host === target && (!o.activeOnly || target === s.players[seat].active),
    effectExecute({ s, seat, ops, result }) {
      const attacker = board(s.players[other(seat)]).find((h) => h.id === s.progress.strike?.user);
      ops.flow.complete(
        result(
          attacker
            ? ops.board.dealEffectCounters({ seat: other(seat), id: attacker.id }, o.counters)
            : 0,
        ),
      );
    },
  };
}
export function makeHandAttachEffectScript(o: {
  id: string;
  effect: (host: InPlayEntityId) => EffectNode[];
}): CardScript {
  return {
    id: o.id,
    didAttachFromHand: ({ trigger }) =>
      trigger.originZone === "hand"
        ? { kind: "effects", nodes: o.effect(trigger.entityId) }
        : undefined,
  };
}
type PickGroup = { min: number; max: number; filter: (d: CardDefinition) => boolean };
type Look = {
  id: string;
  count: number;
  groups: readonly PickGroup[];
  remainder: "deck_shuffle" | "discard";
  reveal: boolean;
};
function dataFor(s: ScriptState, seat: SeatId, o: Look) {
  const top = s.players[seat].deck.slice(0, o.count);
  return {
    top,
    eligible: (index: number) => top.filter((c) => o.groups[index]!.filter(definition(s, c))),
  };
}
function chosen(data: Record<string, unknown> | undefined, top: CardInstanceId[]) {
  const kept = data?.kept;
  return Array.isArray(kept) ? top.filter((c) => kept.includes(c)) : [];
}
function validPick(raw: unknown, pool: CardInstanceId[], group: PickGroup) {
  return (
    Array.isArray(raw) &&
    raw.every((c) => pool.includes(c)) &&
    new Set(raw).size === raw.length &&
    raw.length >= Math.min(pool.length, group.min) &&
    raw.length <= group.max
  );
}
function finishTop(ctx: RuleContext, o: Look, selected: CardInstanceId[], top: CardInstanceId[]) {
  const { seat, ops, result } = ctx;
  ops.zones.move({
    seat,
    from: "deck",
    to: "hand",
    cards: selected,
    reveal: o.reveal ? "public" : "none",
  });
  if (o.remainder === "deck_shuffle") ops.flow.shuffle(seat);
  else
    ops.zones.move({
      seat,
      from: "deck",
      to: "discard",
      cards: top.filter((c) => !selected.includes(c)),
      reveal: "public",
    });
  ops.flow.complete(result(selected.length));
}
/** Show exactly the top N before filtering; keep choices private until all disjoint groups are picked. */
export function makeLookTopPickScript(o: Look): CardScript {
  if (o.groups.length < 1 || o.groups.length > 2)
    throw Error("expected one or two disjoint groups");
  return {
    id: o.id,
    canExecuteEffect: (s, seat) => s.players[seat].deck.length > 0,
    effectPrompt({ s, seat, frame, prompt }) {
      const data = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
      const { top, eligible } = dataFor(s, seat, o);
      if (!data)
        return prompt.selectCards({
          seat,
          zone: "deck",
          reason: "inspect_top",
          min: 0,
          max: 0,
          confirmEmpty: true,
          filter: (c) => top.includes(c),
        });
      const index = Number(data.group),
        group = o.groups[index]!,
        pool = eligible(index);
      return prompt.selectCards({
        seat,
        zone: "deck",
        reason: "choose_from_top",
        filter: (c) => pool.includes(c),
        min: Math.min(group.min, pool.length),
        max: Math.min(group.max, pool.length),
        confirmEmpty: true,
      });
    },
    effectExecute(ctx) {
      const { s, seat, frame, ops, answer } = ctx;
      const { top } = dataFor(s, seat, o),
        data = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
      if (!top.length) return ops.flow.complete(ctx.result(0));
      if (!data) return ops.flow.setStepState({ group: 0 });
      const picked = answer?.kind === "cards" ? answer.cards : [];
      if (data.group === 0 && o.groups.length === 2)
        return ops.flow.setStepState({ group: 1, kept: picked });
      finishTop(ctx, o, [...chosen(data, top), ...picked], top);
    },
    effectValidateStepState(s, f, d) {
      const { top, eligible } = dataFor(s, f.controller, o);
      if (!top.length) return false;
      if (d.group === 0) return Object.keys(d).length === 1;
      return (
        d.group === 1 &&
        o.groups.length === 2 &&
        Object.keys(d).length === 2 &&
        validPick(d.kept, eligible(0), o.groups[0]!)
      );
    },
  };
}
export function makeDiscardEnergyFromOpponentScript(o: {
  id: string;
  specialOnly: boolean;
}): CardScript {
  const filter = (a: AttachmentRecord) =>
    a.role === "special_energy" || (!o.specialOnly && a.role === "basic_energy");
  return {
    id: o.id,
    canExecuteEffect: (s, seat) =>
      board(s.players[other(seat)]).some((h) => h.attachments.some(filter)),
    effectPrompt: ({ seat, prompt }) =>
      prompt.selectAttachments({ seat: other(seat), reason: "discard_energy", filter }),
    effectExecute({ ops, answer, seat, result }) {
      ops.flow.complete(
        result(
          answer?.kind === "attachments"
            ? ops.board.detach({ seat: other(seat), id: answer.host }, answer.cards[0]!)
            : 0,
        ),
      );
    },
  };
}
export function makeDistinctDeckAttachScript(o: {
  id: string;
  attribute: EnergyAttributeCode;
  cap: number;
  activeCondition?: ConditionSpec;
}): CardScript {
  const targets = (s: ScriptState, seat: SeatId) =>
    board(s.players[seat]).filter((h) => pokemon(s, h).attribute === o.attribute);
  const cardOk = (s: ScriptState, c: CardInstanceId) => {
    const d = definition(s, c);
    return d.category === "energy" && d.basic && d.provides?.includes(o.attribute) === true;
  };
  return {
    id: o.id,
    canExecuteEffect: (s, seat) => s.players[seat].deck.length > 0 && targets(s, seat).length > 0,
    effectPrompt({ s, seat, frame, prompt }) {
      const d = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
      if (!d)
        return prompt.selectCards({
          seat,
          zone: "deck",
          reason: "attach_distinct",
          min: 0,
          max: Math.min(o.cap, targets(s, seat).length),
          filter: (c) => cardOk(s, c),
          revealAllToActor: true,
          confirmEmpty: true,
        });
      return prompt.selectEntities({
        seat,
        reason: "attach_energy",
        filter: (h) =>
          targets(s, seat).includes(h) && !(Array.isArray(d.used) && d.used.includes(h.id)),
      });
    },
    effectExecute({ s, seat, frame, ops, answer, result }) {
      if (answer?.kind === "cards" && answer.cards.length)
        return ops.flow.setStepState({ cards: answer.cards, used: [] });
      const d = frame.stepState?.kind === "behavior" ? frame.stepState.data : undefined;
      const cards = Array.isArray(d?.cards) ? d.cards : [],
        used = Array.isArray(d?.used) ? d.used : [];
      const ids = answer?.kind === "entity" ? [...used, answer.entity] : [];
      if (ids.length < cards.length) return ops.flow.setStepState({ cards, used: ids });
      let count = 0,
        hitActive = false;
      for (const [i, id] of ids.entries()) {
        const target = targets(s, seat).find((h) => h.id === id),
          card = s.players[seat].deck.find((c) => c === cards[i]);
        if (!target || !card) throw Error("invalid pending attachment");
        if (ops.board.attach({ seat, id: target.id }, card, "deck")) {
          count++;
          if (target === s.players[seat].active) hitActive = true;
        }
      }
      ops.flow.shuffle(seat);
      if (hitActive && o.activeCondition) ops.board.applyCondition(seat, o.activeCondition);
      ops.flow.complete(result(count));
    },
    effectValidateStepState(s, f, d) {
      const { cards, used } = d,
        hosts = targets(s, f.controller);
      if (Object.keys(d).length !== 2 || !Array.isArray(cards) || !Array.isArray(used))
        return false;
      return (
        cards.length >= 1 &&
        cards.length <= Math.min(o.cap, hosts.length) &&
        used.length < cards.length &&
        new Set(cards).size === cards.length &&
        new Set(used).size === used.length &&
        cards.every((id) => s.players[f.controller].deck.some((c) => c === id && cardOk(s, c))) &&
        used.every((id) => hosts.some((h) => h.id === id))
      );
    },
  };
}
export function makeDiscardRecoveryScript(
  id: string,
  filter: (d: CardDefinition) => boolean,
  max: number,
  zone: "deck" | "hand",
): CardScript {
  return {
    id,
    canExecuteEffect: (s, seat) => s.players[seat].discard.some((c) => filter(definition(s, c))),
    effectPrompt: ({ s, seat, prompt }) =>
      prompt.selectCards({
        seat,
        zone: "discard",
        reason: "recover",
        min: 1,
        max,
        filter: (c) => filter(definition(s, c)),
      }),
    effectExecute({ seat, ops, answer, result }) {
      const cards = answer?.kind === "cards" ? answer.cards : [];
      const m = { seat, from: "discard", cards, reveal: "public" } as const;
      const n =
        zone === "deck"
          ? ops.zones.move({ ...m, to: "deck", position: "bottom" })
          : ops.zones.move({ ...m, to: "hand" });
      if (zone === "deck") ops.flow.shuffle(seat);
      ops.flow.complete(result(n));
    },
  };
}

/** A printed addition counts counters on the current defender at D1, before modifiers. */
export function makeDefenderCounterBonus(per: number): CardScript {
  if (!Number.isSafeInteger(per) || per <= 0 || per % 10) throw Error("invalid damage per counter");
  return {
    id: "std.defender-counters-" + per,
    onQueryDamage({ zone, step, defender }) {
      if (zone === "attack" && step === "D1") return { delta: per * defender.damageCounters };
    },
  };
}

export const standardAttackScripts: readonly CardScript[] = [
  ...[10, 30, 40, 50].map(makeDefenderCounterBonus),
  makeRetaliationCountersScript({ id: "std.retaliate-three", counters: 3, activeOnly: true }),
  {
    id: "std.protect-next-attack-turn",
    effectExecute({ ops, result }) {
      ops.modifiers.lock("protection");
      ops.flow.complete(result(1));
    },
  },
];
