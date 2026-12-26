import type { CardInstanceId, EnergyAttributeCode, AttachmentId } from "../../domain/identity.js";
import { clone, type InPlayEntityRecord } from "../../state/model.js";
import type { EffectNode } from "../../resolution/frame.js";
import { definition, board, pokemon, handRefs } from "../../state/queries.js";
import type { Trigger } from "../../triggers/queue.js";
import { live, suppressed, canAttachEnergy, effectiveTools } from "../../modifiers/index.js";
import { movableBasicEnergy } from "../../choices/filters.js";
import { type EngineTx, effectSeat, emit, pushFrame } from "./core.js";
import { moveCards, takeForPlay } from "./movement.js";
import { checkTarget } from "./protection.js";
import { trigger } from "./reactions.js";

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
  trigger(tx, e, card, "attached", originZone, timing);
}

/** A targeted effect checks the host. Payment and mandatory cleanup detach directly. */
export function detachForEffect(
  tx: EngineTx,
  host: InPlayEntityRecord,
  index: number,
  lost = false,
) {
  if (!host.attachments[index] || checkTarget(tx, host)) return 0;
  detach(tx, host, index, lost);
  return 1;
}

export function detach(
  tx: EngineTx,
  e: InPlayEntityRecord,
  i: number,
  lost = false,
  destination: "discard" | "deck_top" = "discard",
) {
  const a = e.attachments[i];
  if (!a) return;
  const s = tx.s,
    event = s.eventCursor;
  const seat = s.instances[a.card]!.owner;
  const from = { attachments: e };
  if (destination === "deck_top") {
    moveCards(tx, { seat, from, to: "deck", position: "top", cards: [a.card] });
    emit(tx, { type: "attachmentDeckTop", seat, card: a.card });
  } else {
    const qualifies =
      ["A3", "A4", "A5"].includes(s.window) &&
      s.progress.strike?.user === e.id &&
      definition(s, a.card).boomerang &&
      !suppressed(s, e);
    moveCards(tx, { seat, from, to: lost ? "lost_zone" : "discard", cards: [a.card] });
    if (qualifies && s.players[s.current].discard.includes(a.card)) {
      s.progress.delayed.push({ card: a.card, host: e.id, old: a.id, event });
      emit(tx, { type: "boomerang", card: a.card, event });
    }
  }
  tx.s.modifiers = tx.s.modifiers.filter((m) => live(tx.s, m));
}

// Reserve the hand sources until the discard cost is paid. A capture search
// follows attachment, and only happens for cards actually played from hand.
export function handEnergyFrame(tx: EngineTx, cards: CardInstanceId[], host: InPlayEntityRecord) {
  const s = tx.s;
  const profiles = cards.map((card) => definition(s, card).energyProfile);
  const cost = profiles.filter((p) => p?.text === "aurora").length;
  const captures = suppressed(s, host) ? 0 : profiles.filter((p) => p?.text === "capture").length;
  if (!cost && !captures && !profiles.some((p) => p?.onHandAttach)) return false;
  const nodes: EffectNode[] = [];
  if (cost) nodes.push({ kind: "pay_discard_cost", count: cost });
  nodes.push({ kind: "attach_hand_energy" });
  for (let i = 0; i < captures; i++) nodes.push({ kind: "capture_search" });
  pushFrame(tx, nodes, cards, "M", host.id);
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
  for (const card of cards) bind(tx, card, host, "hand");
  if (cards.length === 1) emit(tx, { type: "attach", seat: effectSeat(tx), card: cards[0]! });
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
  zone: "deck" | "hand" | "discard",
) {
  const s = tx.s,
    p = s.players[effectSeat(tx)],
    host = board(p)[index]!;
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

export function selectMovingEnergy(tx: EngineTx, card: CardInstanceId) {
  tx.s.stack.at(-1)!.stepState = { kind: "move_basic_energy", movingEnergy: card };
}

export function moveBasicEnergy(tx: EngineTx, target: number, attribute?: EnergyAttributeCode) {
  const s = tx.s,
    f = s.stack.at(-1)!,
    hosts = board(s.players[f.controller]);
  const card = f.stepState?.kind === "move_basic_energy" ? f.stepState.movingEnergy : undefined;
  const choice = movableBasicEnergy(s, f.controller, attribute).find((a) => a.card === card);
  if (!choice || !hosts[target] || choice.host === target) throw Error("invalid basic energy move");
  const from = hosts[choice.host]!,
    to = hosts[target]!;
  takeForPlay(tx, f.controller, { attachments: from }, [choice.card]);
  s.modifiers = s.modifiers.filter((x) => x.sourceCardId !== choice.card);
  bind(tx, choice.card, to, "attachment");
  delete f.stepState;
  return { selectedCards: [choice.card], selectedTargets: [from.id, to.id] };
}

export function transfer(tx: EngineTx) {
  const s = tx.s,
    p = s.players[effectSeat(tx)],
    e = p.active!,
    b = p.bench[0],
    i = e.attachments.findIndex((a) => a.role.endsWith("energy"));
  if (!b || i < 0) return;
  const a = e.attachments[i]!;
  takeForPlay(tx, effectSeat(tx), { attachments: e }, [a.card]);
  s.modifiers = s.modifiers.filter((x) => x.sourceCardId !== a.card);
  bind(tx, a.card, b, "attachment");
}

export function discardExpiringTools(tx: EngineTx) {
  const s = tx.s;
  for (const host of board(s.players[s.current]))
    for (const tool of effectiveTools(s, host))
      if (definition(s, tool.card).discardAtTurnEnd)
        detach(tx, host, host.attachments.indexOf(tool));
}

export function attachmentEffect(
  tx: EngineTx,
  n: Extract<EffectNode, { kind: "attach_discard" | "detach" }>,
) {
  const s = tx.s,
    p = s.players[effectSeat(tx)],
    e = board(p)[n.target];
  if (!e) return 0;
  if (n.kind === "detach") return detachForEffect(tx, e, n.index);
  const card = p.discard[n.index];
  if (!card || !canAttachEnergy(s, e, definition(s, card), "discard") || checkTarget(tx, e))
    return 0;
  attachEffectEnergy(tx, card, n.target, "discard");
  return 1;
}
