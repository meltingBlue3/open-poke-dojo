import { handAttachmentCost, ownerOf } from "../../modifiers/active.js";
import { getCardScript } from "../../behaviors/registry.js";
import { readView } from "../../behaviors/view.js";
import { scriptParams } from "../../domain/content.js";
import { collectActiveScripts } from "../../behaviors/active.js";
import type { CardInstanceId, AttachmentId } from "../../domain/identity.js";
import { clone, type InPlayEntityRecord } from "../../state/model.js";
import type { EffectNode } from "../../resolution/frame.js";
import { definition, board, pokemon, handRefs } from "../../state/queries.js";
import type { Trigger } from "../../triggers/queue.js";
import { live, suppressed } from "../../modifiers/index.js";
import { type EngineTx, effectSeat, emit, pushFrame } from "./core.js";
import { moveCards, takeForPlay } from "./movement.js";
import { checkTarget, cureStaticConditions } from "./protection.js";
import { drain, trigger } from "./reactions.js";

function hpBonusFilter(d: ReturnType<typeof definition>) {
  const basic = d.hpBonusBasicOnly,
    pokemonType = d.energyProfile?.hpBonusAttribute;
  if (!basic && !pokemonType) return {};
  return { filter: { ...(basic ? { basic: true } : {}), ...(pokemonType ? { pokemonType } : {}) } };
}

export function attach(tx: EngineTx, ref: string, target: number) {
  const s = tx.s,
    seat = s.current,
    p = s.players[seat],
    e = board(p)[target]!;
  const card = p.hand[handRefs(s, seat).indexOf(ref)]!;
  if (handEnergyFrame(tx, [card], e)) return;
  takeForPlay(tx, seat, "hand", [card]);
  p.attached = true;
  bind(tx, card, e, "hand");
  emit(tx, { type: "attach", seat, card });
}

export function bind(
  tx: EngineTx,
  card: CardInstanceId,
  e: InPlayEntityRecord,
  originZone: Trigger["originZone"],
  timing: "immediate" | "batch" = "immediate",
) {
  const s = tx.s,
    d = definition(s, card);
  // Reattachment cancels the original discard response, even if the card leaves again.
  s.progress.delayed = s.progress.delayed.filter((item) => item.card !== card);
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
    ["hp", "max_hp", d.hpBonus, { ...hpBonusFilter(d), ...(special ? { specialText: true } : {}) }],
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
  cureStaticConditions(s, e);
  trigger(tx, e, card, "attached", originZone, timing);
}

/** A targeted effect checks the host. Payment and mandatory cleanup detach directly. */
export function detachForEffect(
  tx: EngineTx,
  host: InPlayEntityRecord,
  index: number,
  destination: "discard" | "lost_zone" | "hand" | "deck_shuffle" = "discard",
) {
  if (!host.attachments[index] || checkTarget(tx, host)) return 0;
  detach(
    tx,
    host,
    index,
    destination === "lost_zone",
    destination === "hand" || destination === "deck_shuffle" ? destination : "discard",
  );
  return 1;
}

export function detach(
  tx: EngineTx,
  e: InPlayEntityRecord,
  i: number,
  lost = false,
  destination: "discard" | "deck_top" | "hand" | "deck_shuffle" = "discard",
) {
  const a = e.attachments[i];
  if (!a) return;
  const s = tx.s,
    event = s.eventCursor;
  const seat = s.instances[a.card]!.owner;
  const from = { attachments: e };
  if (destination === "hand") {
    moveCards(tx, { seat, from, to: "hand", cards: [a.card] });
    emit(tx, { type: "returned", seat, card: a.card });
  } else if (destination === "deck_shuffle") {
    moveCards(tx, { seat, from, to: "deck", position: "shuffle", cards: [a.card] });
  } else if (destination === "deck_top") {
    moveCards(tx, { seat, from, to: "deck", position: "top", cards: [a.card] });
    emit(tx, { type: "attachmentDeckTop", seat, card: a.card });
  } else {
    const script = definition(s, a.card).script,
      params = scriptParams(script);
    const qualifies =
      script &&
      !suppressed(s, e) &&
      getCardScript(script, s.behaviors).didDetach?.(
        readView({ s, card: a.card, host: e, seat, params, zone: "attachment" as const }),
      );
    moveCards(tx, { seat, from, to: lost ? "lost_zone" : "discard", cards: [a.card] });
    if (qualifies && s.players[s.current].discard.includes(a.card)) {
      s.progress.delayed.push({ card: a.card, host: e.id, old: a.id, event });
      emit(tx, { type: "reattachmentScheduled", card: a.card, event });
    }
  }
  tx.s.modifiers = tx.s.modifiers.filter((m) => live(tx.s, m));
}

// Reserve hand cards until any additional attachment cost is paid.
export function handEnergyFrame(tx: EngineTx, cards: CardInstanceId[], host: InPlayEntityRecord) {
  const s = tx.s;
  const defs = cards.map((card) => definition(s, card));
  const cost = defs.reduce((sum, d) => sum + handAttachmentCost(s, host, d), 0);
  if (!cost && !defs.some((d) => d.energyProfile?.onHandAttach)) return false;
  const nodes: EffectNode[] = [];
  if (cost) nodes.push({ kind: "pay_discard_cost", count: cost });
  pushFrame(tx, nodes, cards, "M", host.id);
  if (!cost) finishHandEnergy(tx);
  return true;
}

export function finishHandEnergy(tx: EngineTx) {
  const s = tx.s,
    p = s.players[effectSeat(tx)],
    f = s.stack.at(-1)!;
  const host = board(p).find((e) => e.id === f.iterationTarget)!;
  const cards = f.sourceCards;
  if (!host || cards.some((card) => !p.hand.includes(card)))
    throw Error("hand energy left its source");
  takeForPlay(tx, effectSeat(tx), "hand", cards);
  p.attached = true;
  if (cards.length > 1) {
    emit(tx, { type: "attach", seat: effectSeat(tx), card: cards[0]! });
    emit(tx, {
      type: "attachBatch",
      seat: effectSeat(tx),
      target: host.id,
      members: cards,
    });
  }
  // Replacement costs reserve every member of the batch. Reactions see the final attachments.
  for (const card of cards) bind(tx, card, host, "hand", "batch");
  drain(tx);
  if (cards.length === 1) emit(tx, { type: "attach", seat: effectSeat(tx), card: cards[0]! });
  if (!suppressed(s, host)) {
    const effects = cards.flatMap((card) => {
      const spec = definition(s, card).energyProfile?.onHandAttach;
      return spec && (!spec.hostAttribute || spec.hostAttribute === pokemon(s, host).attribute)
        ? spec.effect
        : [];
    });
    f.nodes.splice(f.costCommitted ? f.stepIndex + 1 : 0, 0, ...clone(effects));
  }
  return cards.length;
}

export function prepareEnergy(
  tx: EngineTx,
  cards: CardInstanceId[],
  kind: "attach_deck_energy" | "attach_effect_energy",
) {
  tx.s.stack.at(-1)!.stepState = { kind, cards, next: 0 };
}

export function attachNextEnergy(
  tx: EngineTx,
  index: number,
  sameHost = false,
  zone: "deck" | "hand" | "discard" = "deck",
) {
  const f = tx.s.stack.at(-1)!;
  const plan = f.stepState;
  if (plan?.kind !== (zone === "deck" ? "attach_deck_energy" : "attach_effect_energy"))
    throw Error(zone === "deck" ? "missing deck energy plan" : "missing effect energy plan");
  do {
    attachEffectEnergy(tx, plan.cards[plan.next++]!, index, zone);
  } while (sameHost && plan.next < plan.cards.length);
  if (plan.next < plan.cards.length) return;
  delete f.stepState;
  return plan.cards;
}

export function attachEffectEnergy(
  tx: EngineTx,
  card: CardInstanceId,
  index: number,
  zone: "deck" | "hand" | "discard" | { prize: number },
) {
  const s = tx.s,
    seat = effectSeat(tx),
    p = s.players[seat],
    host = board(p)[index]!;
  if (typeof zone === "object") {
    if (p.prizes[zone.prize]?.card !== card || !host) throw Error("invalid prize attachment");
    emit(tx, { type: "prizeDiscarded", seat, slot: zone.prize, card });
    takeForPlay(tx, seat, zone, [card]);
    bind(tx, card, host, "prizes");
    return;
  }
  const pos = p[zone].indexOf(card);
  if (pos < 0 || !host)
    throw Error(zone === "deck" ? "selected energy left deck" : "selected Energy left source zone");
  takeForPlay(tx, effectSeat(tx), zone, [card]);
  if (zone === "hand") emit(tx, { type: "handPlayed", seat: effectSeat(tx), card });
  bind(tx, card, host, zone);
}

export function attachNextEffectEnergy(
  tx: EngineTx,
  index: number,
  zone: "hand" | "discard",
  sameHost = false,
) {
  return attachNextEnergy(tx, index, sameHost, zone);
}

export function removeBoardEnergy(tx: EngineTx, cards: CardInstanceId[], lost: boolean) {
  for (const host of board(tx.s.players[effectSeat(tx)]))
    for (const card of cards) {
      const index = host.attachments.findIndex((a) => a.card === card);
      if (index >= 0) detach(tx, host, index, lost);
    }
}

export function transfer(
  tx: EngineTx,
  from: InPlayEntityRecord,
  to: InPlayEntityRecord,
  card: CardInstanceId,
) {
  const s = tx.s,
    seat = ownerOf(s, from);
  if (
    from === to ||
    !board(s.players[seat]).includes(to) ||
    !from.attachments.some((a) => a.card === card && a.role.endsWith("energy"))
  )
    throw Error("invalid energy transfer");
  if (checkTarget(tx, from) || checkTarget(tx, to)) return false;
  takeForPlay(tx, seat, { attachments: from }, [card]);
  s.modifiers = s.modifiers.filter((x) => x.sourceCardId !== card);
  bind(tx, card, to, "attachment");
  return true;
}

export function discardExpiringTools(tx: EngineTx) {
  for (const { source, script } of collectActiveScripts(tx.s, "onTurnEnd")) {
    if (script.onTurnEnd!(readView(source)) !== "discard" || !source.host) continue;
    const index = source.host.attachments.findIndex((a) => a.card === source.card);
    if (index >= 0) detach(tx, source.host, index);
  }
}
