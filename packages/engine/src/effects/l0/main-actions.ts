import { collectActiveScripts } from "../../behaviors/active.js";
import { readView } from "../../behaviors/view.js";
import { manualEffect } from "../../behaviors/registry.js";
import type { AbilitySlotDefinition } from "../../domain/content.js";
import type { InPlayEntityRecord } from "../../state/model.js";
import type { CardInstanceId } from "../../domain/identity.js";
import { definition, board, top, handRefs } from "../../state/queries.js";
import { rewritten } from "../../modifiers/rules.js";
import { isHandCost } from "../../domain/content.js";
import { queryEffectiveAbilities } from "../../modifiers/index.js";
import type { DynamicAction } from "../../state/model.js";
import { newEntity } from "./position.js";
import { type EngineTx, flip, emit, pushFrame } from "./core.js";
import { leavePlay, evolve } from "./board.js";
import { moveCards, takeForPlay } from "./movement.js";
import { bind } from "./attachments.js";

export function power(
  tx: EngineTx,
  powerKind: "vstar" | "gx",
  slot: string,
  sourceCardId: CardInstanceId,
  grantAttachmentId?: string,
) {
  const s = tx.s,
    seat = s.current;
  s.players[seat][powerKind === "gx" ? "gxUsed" : "vstarUsed"] = true;
  emit(tx, {
    type: "power",
    seat,
    powerKind,
    slot,
    sourceCardId,
    ...(grantAttachmentId ? { grantAttachmentId } : {}),
  });
}

export function dynamic(tx: EngineTx, a: DynamicAction) {
  const s = tx.s,
    seat = s.current,
    p = s.players[seat];
  if (a.kind === "assemble") {
    const cards = a.parts.map((i) => p.discard[i]!),
      card = cards[0]!;
    takeForPlay(tx, seat, "discard", cards);
    p.vunionAssembled.push(a.group);
    p.bench.push(newEntity(s, card, cards));
    return;
  }
  if (a.kind === "use_stadium") {
    const source = s.stadium!.card,
      d = definition(s, source);
    if (d.category !== "trainer" || d.subtype !== "stadium") throw Error("invalid stadium");
    p.stadiumUsed = true;
    pushFrame(tx, d.effect, [source], "M");
    return;
  }
  if (a.kind === "discard_self") return leavePlay(tx, seat, board(p)[a.target]!);
  if (a.kind === "ability") return useAbility(tx, a);
  const refs = handRefs(s, seat),
    card = p.hand[refs.indexOf(a.card)]!;
  if (a.kind === "evolve" && a.candy) {
    const item = p.hand[refs.indexOf(a.candy)]!;
    emit(tx, { type: "handPlayed", seat, card: item });
    moveCards(tx, { seat, from: "hand", to: "discard", cards: [item], cause: "play" });
  }
  emit(tx, { type: "handPlayed", seat, card });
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
        outgoing.staticModifiers?.some(
          (m) => m.kind === "bench_limit" && m.limit > s.config.rules.benchSize,
        )
      )
        s.overflowFirst = s.stadium.owner;
      const alsoDiscardIncoming = collectActiveScripts(s, "wouldEnterStadium").some(
        ({ script, source }) =>
          script.wouldEnterStadium!(readView({ ...source, incoming: card })) === "discard",
      );
      moveCards(tx, {
        seat: s.stadium.owner,
        from: "stadium",
        to: "discard",
        cards: [s.stadium.card],
      });
      if (alsoDiscardIncoming) {
        // The incoming Stadium was played from hand, but never applies its effects.
        moveCards(tx, { seat, from: "hand", to: "discard", cards: [card], cause: "play" });
        return;
      }
    }
    takeForPlay(tx, seat, "hand", [card]);
    s.stadium = { card, owner: seat, enteredAtCommit: s.commitVersion + 1 };
    return;
  }
  const e = board(p)[a.target]!;
  takeForPlay(tx, seat, "hand", [card]);
  if (a.kind !== "evolve") return bind(tx, card, e, "hand");
  evolve(tx, e, card, "hand");
}

function useAbility(tx: EngineTx, a: Extract<DynamicAction, { kind: "ability" }>) {
  const s = tx.s,
    p = s.players[s.current];
  const e = board(p)[a.target]!,
    ability = queryEffectiveAbilities(s, e).find(
      (x) => x.id === a.slot && x.attachment === a.attachment,
    )!,
    source = a.attachment === undefined ? top(e) : e.attachments[a.attachment]!.card;
  recordAbilityUse(tx, e, ability, source, a.attachment);
  if (ability.activation?.trigger === "manual") {
    if (ability.activation.endTurn) s.progress.endTurn = "ability";
    pushFrame(tx, ability.activation.effect, [source], "M");
  } else {
    const nodes = manualEffect(s, s.current, e, ability, source);
    if (!nodes?.length) throw Error("unavailable scripted ability");
    pushFrame(tx, nodes, [source], "M");
  }
}

export function recordAbilityUse(
  tx: EngineTx,
  host: InPlayEntityRecord,
  ability: AbilitySlotDefinition,
  source: CardInstanceId,
  attachment?: number,
) {
  const p = tx.s.players[tx.s.current];
  const grant = attachment === undefined ? undefined : host.attachments[attachment];
  if (ability.powerKind) power(tx, ability.powerKind, ability.id, source, grant?.id);
  if (ability.quota && ability.quota !== "unlimited") {
    p.entityAbilityUsed.push(host.id + "/" + ability.id);
    p.namedAbilityUsed.push(typeof ability.quota === "object" ? ability.quota.group : ability.id);
  }
}

export function trainer(tx: EngineTx, refs: string[], checked = false) {
  const s = tx.s,
    seat = s.current,
    p = s.players[seat],
    hand = handRefs(s, seat);
  const cards = refs.map((r) => p.hand[hand.indexOf(r)]!),
    d = definition(s, cards[0]!);
  if (d.category !== "trainer") throw Error("invalid trainer");
  if (!checked && s.config.rules.trainerCheck && d.subtype === "item") {
    const passed = flip(tx, "trainer-check");
    emit(tx, { type: "trainerCheck", seat, passed });
    if (!passed) {
      moveCards(tx, { seat, from: "hand", to: "discard", cards, cause: "play" });
      return false;
    }
  }
  const text = rewritten(s, seat, d);
  if (text.category !== "trainer") throw Error("trainer");
  pushFrame(tx, text.effect, cards, "M");
  // A cost prompt reserves the source in hand until payment commits.
  if (!isHandCost(text.effect[0])) stageTrainer(tx);
  return true;
}

export function stageTrainer(tx: EngineTx) {
  const s = tx.s,
    seat = s.current,
    p = s.players[seat],
    cards = s.stack[0]!.sourceCards,
    d = definition(s, cards[0]!);
  if (d.category !== "trainer") throw Error("invalid source");
  moveCards(tx, {
    seat,
    from: "hand",
    to: "staging",
    cards,
    entry: { purpose: "in_use_trainer", frameId: s.stack[0]!.frameId, disposal: "discard" },
  });
  if (d.subtype === "supporter") {
    p.supporterUsed = true;
    if (d.supporterKey) s.progress.supporter = d.supporterKey;
  }
  emit(tx, { type: "trainerUsed", seat, cards });
}

export function dispose(tx: EngineTx) {
  const s = tx.s,
    frame = s.stack[0]!;
  const cards = s.staging.filter((x) => x.frameId === frame.frameId).map((x) => x.card);
  moveCards(tx, { seat: frame.controller, from: "staging", to: "discard", cards });
  for (const card of cards)
    frame.disposedSources.push({
      card,
      destination: s.players[frame.controller].lostZone.includes(card) ? "lost_zone" : "discard",
    });
  return cards.length;
}
