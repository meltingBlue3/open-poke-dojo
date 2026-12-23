import {
  movableBasicEnergy,
  evolutionFromDeckEligible,
  matchesFilter,
} from "../choices/filters.js";
import type { FormLayer, AttachmentRecord } from "../state/model.js";
import { intent, stateDigest, digest } from "../state/evidence.js";
import { canAttachEnergy, overflows } from "../modifiers/index.js";
import { actor } from "../modifiers/rules.js";
import { basics, evolvesFrom, pokemon } from "../state/queries.js";
import { isBasic, isHandCost, seats, other, validateDeck } from "../domain/content.js";
import { victory } from "../checkpoints/victory.js";
import { instanceId, manifest } from "../effects/mutate.js";
import type { ResolutionFrame } from "../resolution/frame.js";
import { canonical, type MatchState } from "../state/model.js";
import { board, definition, remainingHP } from "../state/queries.js";
import { promptFor, allowed } from "../legality/queries.js";
import { consume, type RandomState } from "../random/index.js";
import { project } from "../visibility/projector.js";
import { energyAttribute, effectEnergyHosts, effectEnergyMatch } from "../choices/filters.js";
function validPrivateSelection(s: MatchState, f: ResolutionFrame) {
  const n = f.nodes[f.stepIndex];
  if (
    f.burstPrize &&
    (n?.kind !== "discard_prize_attach_energy" ||
      !s.players[f.controller].prizes.some((x) => x.faceUp && x.card === f.burstPrize) ||
      definition(s, f.burstPrize).category !== "energy")
  )
    return false;
  if (
    f.inspected !== undefined &&
    (n?.kind !== "shuffle_opponent_hand_card" ||
      !s.players[other(f.controller)].hand.includes(f.inspected))
  )
    return false;
  if (
    f.movingEnergy &&
    (n?.kind !== "move_basic_energy" ||
      !movableBasicEnergy(s, f.controller, n.attribute).some((a) => a.card === f.movingEnergy))
  )
    return false;
  if (f.blindSelected || f.inspectedCards) {
    if (n?.kind !== "shuffle_opponent_hand_cards" || (f.blindSelected && f.inspectedCards))
      return false;
    const hand = s.players[other(f.controller)].hand;
    const count = Math.min(n.count, hand.length);
    if (
      f.blindSelected &&
      (f.blindSelected.length >= count ||
        new Set(f.blindSelected).size !== f.blindSelected.length ||
        f.blindSelected.some((i) => !Number.isInteger(i) || i < 0 || i >= hand.length))
    )
      return false;
    if (
      f.inspectedCards &&
      (f.inspectedCards.length !== count ||
        new Set(f.inspectedCards).size !== count ||
        f.inspectedCards.some((id) => !hand.includes(id)))
    )
      return false;
  }
  if (!f.pendingEnergy) return true;
  const { cards, next } = f.pendingEnergy;
  const p = s.players[f.controller];
  if (n?.kind === "attach_effect_energy") {
    const slots = effectEnergyHosts(s, f.controller, n, f.sourceCards[0], f.iterationTarget);
    return (
      Number.isSafeInteger(next) &&
      next >= 0 &&
      next < cards.length &&
      cards.length <= n.max &&
      new Set(cards).size === cards.length &&
      cards.every(
        (id, i) =>
          effectEnergyMatch(definition(s, id), n) &&
          (i >= next
            ? p[n.zone].includes(id) &&
              slots.some((slot) => canAttachEnergy(s, board(p)[slot]!, definition(s, id), n.zone))
            : slots.some((slot) => board(p)[slot]!.attachments.some((a) => a.card === id))),
      )
    );
  }
  return (
    n?.kind === "attach_deck_energy" &&
    !n.toSource &&
    Number.isSafeInteger(next) &&
    next >= 0 &&
    next < cards.length &&
    (!n.sameHost || next === 0) &&
    (!n.distinctTargets ||
      board(p).filter((host) => host.attachments.some((a) => cards.slice(0, next).includes(a.card)))
        .length === next) &&
    cards.length <= n.max &&
    (!n.distinctAttributes ||
      new Set(cards.map((id) => energyAttribute(definition(s, id), n))).size === cards.length) &&
    new Set(cards).size === cards.length &&
    (!n.sameHost ||
      board(p).some(
        (host) =>
          (!n.namePrefix || pokemon(s, host).name.startsWith(n.namePrefix)) &&
          (!n.hostTrait || pokemon(s, host).ruleTags?.includes(n.hostTrait)) &&
          cards.every((id) => canAttachEnergy(s, host, definition(s, id), "deck")),
      )) &&
    cards.every((id, i) => {
      if (
        i >= next
          ? !(n.lookTop ? p.deck.slice(0, n.lookTop - next) : p.deck).includes(id)
          : !board(p).some(
              (host) =>
                (!n.namePrefix ||
                  definition(s, host.layers.at(-1)!.card).name.startsWith(n.namePrefix)) &&
                (!n.hostTrait || pokemon(s, host).ruleTags?.includes(n.hostTrait)) &&
                canAttachEnergy(s, host, definition(s, id), "deck") &&
                host.attachments.some((a) => a.card === id),
            )
      )
        return false;
      return energyAttribute(definition(s, id), n) !== undefined;
    })
  );
}
function validEvolution(s: MatchState, f: ResolutionFrame) {
  if (!f.evolution) return true;
  const { targets, choices } = f.evolution,
    n = f.nodes[f.stepIndex],
    p = s.players[f.controller];
  const cards = choices.filter((id) => id !== null);
  return (
    (n?.kind === "evolve_bench" || n?.kind === "evolve_from_deck") &&
    targets.length > 0 &&
    targets.length <= (n.kind === "evolve_bench" ? n.max : 1) &&
    new Set(targets).size === targets.length &&
    choices.length < targets.length &&
    new Set(cards).size === cards.length &&
    targets.every((target, i) => {
      const host = (n.kind === "evolve_bench" ? p.bench : board(p)).find((e) => e.id === target);
      const card = choices[i];
      return (
        !!host &&
        (n.kind !== "evolve_from_deck" || evolutionFromDeckEligible(s, f.controller, host, n)) &&
        (i >= choices.length ||
          card === null ||
          (!!card && p.deck.includes(card) && evolvesFrom(s, host, card)))
      );
    })
  );
}

function validLayer(s: MatchState, l: FormLayer) {
  if (l.cards[0] !== l.card) return false;
  const d = definition(s, l.card);
  if (d.category !== "pokemon" || d.stage !== "vunion") return l.cards.length === 1;
  return (
    l.cards.length === 4 &&
    l.cards.every((card, i) => {
      const part = definition(s, card);
      return (
        part.category === "pokemon" &&
        part.vunionGroup === d.vunionGroup &&
        part.vunionPart === i + 1
      );
    })
  );
}
function validAttachment(s: MatchState, x: AttachmentRecord) {
  const d = definition(s, x.card);
  return (
    x.role ===
    (d.asAttachment ??
      (d.category === "energy"
        ? d.basic
          ? "basic_energy"
          : "special_energy"
        : d.category === "trainer" && d.subtype === "pokemon_tool"
          ? "pokemon_tool"
          : null))
  );
}
import { advancedChecks } from "./advanced.js";
export interface Violation {
  code: string;
  detail: string;
}
const natural = (n: number) => Number.isSafeInteger(n) && n >= 0;
export function checkInvariants(s: MatchState) {
  const errors: Violation[] = [];
  function check(code: string, ok: unknown, detail: string) {
    if (!ok) errors.push({ code, detail });
  }
  try {
    const { config: c, events, next } = s;
    const task = s.progress.task;
    check(
      "I01",
      c.matchId &&
        canonical(s.manifest) === canonical(manifest(c)) &&
        Object.values(s.manifest).every(Boolean) &&
        Object.keys(s.instances).length === 120 &&
        Object.keys(s.players).length === 2 &&
        c.rules.deckSize === 60 &&
        c.rules.prizeCount === 6 &&
        c.rules.benchSize === 5 &&
        c.rules.copyLimit === 4,
      "opening manifest",
    );
    const choice = events[1];
    check(
      "I01",
      choice?.type === "choice" &&
        choice.choiceHolder === s.choiceHolder &&
        s.choiceHolder === (s.random.records[0]?.result ? "A" : "B"),
      "choice holder",
    );
    advancedChecks(s, check);
    check(
      "I06",
      !s.triggers.length || task?.kind === "batch" || s.progress.interrupted?.kind === "batch",
      "unprocessed triggers",
    );
    check("I07", !s.stack.length || !s.pendingPrizes.length, "premature prize");
    check(
      "I06",
      !s.attackDamaged.length ||
        (s.window === "A5" &&
          s.stack.length > 0 &&
          s.attackDamaged.every((id) =>
            board(s.players[other(s.current)]).some((e) => e.id === id),
          )),
      "attack response",
    );
    for (const frame of s.stack) {
      const payments = frame.locals.flatMap((x) => x.paidCards ?? []);
      check(
        "I07",
        new Set(payments).size === payments.length && frame.costCommitted === payments.length > 0,
        "cost commitment",
      );
      for (const [index, cost] of frame.nodes.slice(0, frame.stepIndex).entries()) {
        if (!isHandCost(cost)) continue;
        const paid = frame.locals[index]?.paidCards ?? [];
        check(
          "I07",
          frame.costCommitted &&
            paid.length === cost.count &&
            new Set(paid).size === paid.length &&
            paid.every(
              (card) =>
                ((cost.kind !== "pay_lost_zone_cost" &&
                  s.players[frame.controller].discard.includes(card)) ||
                  s.players[frame.controller].lostZone.includes(card)) &&
                (!cost.filter ||
                  matchesFilter(definition(s, card), cost.filter, s.config.rules.toolsAreItems)) &&
                !frame.sourceCards.includes(card),
            ) &&
            events.some(
              (e) =>
                (e.type === "cardsDiscarded" || e.type === "cardsLost") &&
                e.fromHand &&
                e.cards.every((c) => paid.includes(c)),
            ),
          "payment evidence",
        );
      }
    }
    const recipients: MatchState["attackDamaged"] = [];
    let attackingSeat: MatchState["current"] | undefined;
    const earned: MatchState["pendingPrizes"] = [];
    events.forEach((e, index) => {
      if (e.type === "attack") attackingSeat = e.seat;
      if (e.type === "damage" && e.trace.D6 > 0 && e.seat !== attackingSeat)
        recipients.push(e.target);
      if (e.type === "attackDamageRecipients") {
        check("I07", canonical(e.targets) === canonical(recipients), "A6 damage recipients");
        recipients.length = 0;
      }
      if (e.type === "knockout") {
        check(
          "I07",
          natural(e.prizes) && e.knockoutId === index && s.instances[e.card]?.owner === e.seat,
          "confirmed knockout",
        );
        for (let n = 0; n < Math.min(60, e.prizes); n++)
          earned.push({ seat: other(e.seat), knockoutId: index });
      }
      if (e.type === "bonusPrize") earned.unshift({ seat: e.seat, knockoutId: index });
      if (e.type === "prizeCapped") {
        const i = earned.findIndex((x) => x.knockoutId === e.knockoutId && x.seat === e.seat);
        const taken = events
          .slice(0, index)
          .filter(
            (x) => (x.type === "prize" || x.type === "prizeDiscarded") && x.seat === e.seat,
          ).length;
        check(
          "I07",
          i >= 0 && earned.filter((x) => x.seat === e.seat).length > 6 - taken,
          "excess prize",
        );
        if (i >= 0) earned.splice(i, 1);
      }
      if (e.type === "prize") {
        const due = earned.shift();
        check("I07", due?.seat === e.seat && due.knockoutId === e.knockoutId, "prize entitlement");
      }
    });
    check("I07", canonical(recipients) === canonical(s.attackDamaged), "pending A4 damage");
    check("I07", canonical(earned) === canonical(s.pendingPrizes), "pending prizes");
    for (const a of seats) {
      const issued =
        s.inputs.filter((i) => i.payload.type === "decision" && i.actorSeat === a).length +
        Number(
          next.type === "decision" &&
            next.group.prompts.some((p) => p.seat === a) &&
            !next.group.sealed[a],
        );
      check("I08", s.observerPromptSeq[a] === issued, "seat prompt generation");
    }
    const all = new Set<string>();
    const windows = events.filter((e) => e.type === "window");
    // I04 permits transient zero HP. I06 independently verifies the path to A7.
    if (["A4", "A5", "A6"].includes(s.window))
      check(
        "I06",
        windows.at(-1)?.window === s.window &&
          (s.window !== "A5" || s.stack[0]?.returnTarget === "A6"),
        "attack continuation",
      );
    const turns = windows.filter((e) => e.window === "T0");
    // Every new T0 after the opening must follow a completed checkup checkpoint.
    const checkups = windows.filter((w) => w.window === "C");
    const checkedTurns = windows.every(
      (w, i) =>
        w.window !== "T0" ||
        w.turn === 1 ||
        (windows[i - 1]?.window === "V" &&
          windows[i - 1]?.turn === w.turn - 1 &&
          windows.slice(0, i).findLast((x) => x.window === "C")?.turn === w.turn - 1),
    );
    const clock = windows.filter((e) => ["T0", "T1", "Z", "C"].includes(e.window));
    check(
      "I05",
      checkedTurns &&
        turns.length === s.turn &&
        clock.length ===
          (s.turn
            ? 4 * s.turn -
              (clock.at(-1)?.window === "C" &&
              s.checkpointOrigin === "checkup" &&
              ["K", "H", "C", "ended"].includes(s.window)
                ? 0
                : clock.at(-1)?.window === "Z" && s.checkpointOrigin === "end_turn"
                  ? 1
                  : 2)
            : 0) &&
        clock.every(
          (e, i) =>
            e.window === ["T0", "T1", "Z", "C"][i % 4] &&
            e.turn === Math.floor(i / 4) + 1 &&
            (e.window === "C"
              ? e.seat === null &&
                e.previousSeat === turns[e.turn - 1]?.seat &&
                e.nextSeat ===
                  (turns[e.turn]?.seat ?? s.extraTurnQueue[0] ?? other(e.previousSeat)) &&
                (windows[windows.indexOf(e) + 1]?.window === "K" ||
                  (task?.kind === "checkup" && e.turn === s.turn))
              : e.seat === turns[e.turn - 1]?.seat),
        ) &&
        turns.every((e, i) => e.seat === (i ? checkups[i - 1]?.nextSeat : s.first)) &&
        (!s.turn || turns.at(-1)?.seat === s.current),
      "turn chain",
    );
    for (const a of seats) {
      const p = s.players[a],
        deck = c.decks[a];
      check(
        "I01",
        validateDeck(deck, c.content, c.rules) &&
          deck.every((printId, i) => {
            const id = instanceId(a, i);
            return canonical(s.instances[id]) === canonical({ id, owner: a, printId });
          }),
        a + " roster",
      );
      const cards = [
        ...(s.stadium?.owner === a ? [s.stadium.card] : []),
        ...(s.progress.reset?.seat === a ? s.progress.reset.cards : []),
        ...p.hand,
        ...p.deck,
        ...p.discard,
        ...p.lostZone,
        ...p.prizes.flatMap((x) => (x.card ? [x.card] : [])),
        ...s.staging.filter((x) => x.owner === a).map((x) => x.card),
      ];
      check(
        "I03",
        canonical(s.pendingOverflows) === canonical(overflows(s)) &&
          (!s.pendingOverflows.length ||
            (["K", "H", "A4", "A5", "M", "C"].includes(s.window) &&
              next.type === "decision" &&
              next.group.prompts[0]?.kind === "overflow")),
        a + " bench",
      );
      for (const e of board(p)) {
        const ids = [e.id, ...e.layers.map((l) => l.id), ...e.attachments.map((x) => x.id)];
        check(
          "I03",
          e.formGeneration >= e.layers.length &&
            e.layers.length >= 1 &&
            ids.every((id) => id && !all.has(id) && all.add(id)) &&
            e.layers.every(
              (l) =>
                l.role === "pokemon" &&
                validLayer(s, l) &&
                (definition(s, l.card).category === "pokemon" || !!definition(s, l.card).asPokemon),
            ) &&
            e.attachments.every((x) => x.host === e.id && validAttachment(s, x)),
          a + " host or form",
        );
        cards.push(...e.layers.flatMap((l) => l.cards), ...e.attachments.map((x) => x.card));
        check(
          "I04",
          natural(e.damageCounters) &&
            new Set(e.statuses).size === e.statuses.length &&
            e.statuses.every((x) =>
              ["sleep", "paralysis", "confusion", "poison", "burn"].includes(x),
            ) &&
            e.statuses.filter((x) => !["burn", "poison"].includes(x)).length <= 1 &&
            (!e.layers.length ||
              (remainingHP(s, e) > 0 && !e.pendingKnockout) ||
              task?.kind === "checkup" ||
              (s.window === "M" && next.type === "decision" && s.stack[0]?.returnTarget === "M") ||
              ["A4", "A5", "A6"].includes(s.window) ||
              ["A7", "K"].includes(s.window)),
          a + " counters or conditions",
        );
      }
      check(
        "I02",
        cards.length === 60 &&
          new Set(cards).size === 60 &&
          cards.every((id) => s.instances[id]?.owner === a),
        a + " conservation",
      );
      check(
        "I05",
        turns.filter((e) => e.type === "window" && e.seat === a).length === p.personalTurns,
        a + " personal turns",
      );
      const taken = events.filter((e) => e.type === "prize").filter((e) => e.seat === a);
      const placed = events.filter((e) => e.type === "prizesPlaced").filter((e) => e.seat === a);
      const assigned = [...(placed[0]?.cards ?? [])];
      const emptied = new Set<number>();
      const faceUp = new Set<number>();
      const shuffles = s.random.records.flatMap((r, i) =>
        r.purpose === "shuffle-prizes-" + a ? [i] : [],
      );
      for (const [index, event] of events.entries()) {
        if (!("seat" in event) || event.seat !== a) continue;
        if (event.type === "prizeFaceUp") {
          check(
            "I07",
            assigned[event.slot] === event.card &&
              !emptied.has(event.slot) &&
              !faceUp.has(event.slot),
            "newly exposed Prize",
          );
          faceUp.add(event.slot);
        }
        if (event.type === "prize" || event.type === "prizeDiscarded") {
          faceUp.delete(event.slot);
          check(
            "I07",
            assigned[event.slot] === event.card && !emptied.has(event.slot),
            "taken Prize",
          );
          emptied.add(event.slot);
        }
        if (event.type === "prizeSwap") {
          [assigned[event.i], assigned[event.j]] = [assigned[event.j]!, assigned[event.i]!];
          const left = faceUp.has(event.i),
            right = faceUp.has(event.j);
          faceUp.delete(event.i);
          faceUp.delete(event.j);
          if (left) faceUp.add(event.j);
          if (right) faceUp.add(event.i);
        }
        if (event.type === "prizesShuffled") {
          faceUp.clear();
          const { slots, exchange, randomIndex } = event;
          const order = s.random.records[randomIndex]?.result;
          const available = assigned.flatMap((_, i) => (emptied.has(i) ? [] : [i]));
          check(
            "I07",
            shuffles.shift() === randomIndex &&
              Array.isArray(order) &&
              order.length === available.length &&
              canonical(slots) === canonical(available),
            "Prize shuffle evidence",
          );
          if (exchange) {
            const { slot, source, card } = exchange;
            const reveal = events[index - 1];
            const played = events
              .slice(0, index)
              .findLast((e) => e.type === "trainerUsed" && e.seat === a);
            check(
              "I07",
              available.includes(slot) &&
                assigned[slot] === card &&
                isBasic(definition(s, card)) &&
                reveal?.type === "cardsRevealed" &&
                reveal.seat === a &&
                reveal.cards.length === 1 &&
                reveal.cards[0] === card &&
                played?.type === "trainerUsed" &&
                played.cards.length === 1 &&
                played.cards[0] === source,
              "Prize exchange evidence",
            );
            assigned[slot] = source;
          }
          const cards = available.map((i) => assigned[i]!);
          if (Array.isArray(order))
            available.forEach((slot, i) => {
              assigned[slot] = cards[order[i]!]!;
            });
        }
      }
      check("I07", !shuffles.length, "unaccounted Prize shuffle");
      const reset = s.progress.reset?.seat === a ? s.progress.reset : null;
      if (reset)
        check(
          "I30",
          task?.kind === "effect" &&
            reset.cards.length === 6 &&
            reset.cards.every((id, i) => id === assigned[i]) &&
            p.prizes.every((x) => !x.card),
          "reset occupancy",
        );
      check(
        "I07",
        placed.length === Number(!!p.prizes.length) &&
          assigned.length === p.prizes.length &&
          new Set(assigned.filter((_, i) => !emptied.has(i))).size ===
            assigned.length - emptied.size &&
          new Set(placed[0]?.cards).size === assigned.length &&
          assigned.every((id) => s.instances[id]?.owner === a) &&
          taken.every((e) => assigned[e.slot] === e.card) &&
          p.prizes.every((x, i) => x.card === null || assigned[i] === x.card),
        "prize instances",
      );
      check(
        "I07",
        p.prizes.length === (s.turn || p.active ? 6 : 0) &&
          p.prizes.every(
            (x, i) =>
              x.slot === i &&
              faceUp.has(i) === !!x.faceUp &&
              emptied.has(i) === (!x.card && !reset),
          ),
        a + " prize history",
      );
      const since = events.slice(
        events.findLastIndex((e) => e.type === "window" && e.window === "T0" && e.seat === a) + 1,
      );
      const supporters = since.filter((e) => {
        if (e.type !== "trainerUsed" || e.seat !== a) return false;
        const card = definition(s, e.cards[0]!);
        return card.category === "trainer" && card.subtype === "supporter";
      });
      for (const kind of ["vstar", "gx"] as const) {
        const used = events.filter(
          (e) => e.type === "power" && e.seat === a && e.powerKind === kind,
        );
        check(
          "I09",
          used.length === Number(kind === "vstar" ? p.vstarUsed : p.gxUsed),
          "power usage",
        );
      }
      check("I07", supporters.length === Number(p.supporterUsed), "supporter usage");
      for (const kind of ["attach", "retreat"] as const)
        check(
          "I09",
          since.filter((e) => e.type === kind && e.seat === a).length ===
            Number(kind === "attach" ? p.attached : p.retreated),
          a + " turn usage " + kind,
        );
      check(
        "I11",
        natural(p.epoch) &&
          p.deckEpoch === s.random.records.filter((r) => r.purpose === "shuffle-" + a).length &&
          p.epoch ===
            events.filter(
              (e) =>
                (e.type === "cardsDiscarded" || e.type === "cardsLost") &&
                e.seat === a &&
                e.fromHand,
            ).length +
              s.random.records.filter(
                (r) => r.purpose === "shuffle-" + a || r.purpose === "shuffle-hand-" + a,
              ).length +
              events.filter(
                (e) =>
                  "seat" in e &&
                  e.seat === a &&
                  (e.type === "handPlayed" ||
                    e.type === "handDeckTopSwapped" ||
                    e.type === "handCardsReturned" ||
                    e.type === "handCardsBenched" ||
                    e.type === "attach" ||
                    e.type === "trainerUsed" ||
                    (e.type === "trainerCheck" && !e.passed)),
              ).length +
              s.inputs.filter(
                (i) =>
                  i.actorSeat === a &&
                  i.payload.type === "decision" &&
                  ["placement", "supplement"].includes(i.payload.decision.kind) &&
                  !(i.payload.decision.kind === "placement" && !i.payload.decision.active) &&
                  !(next.type === "decision" && next.group.sealed[a]?.kind === "placement"),
              ).length,
        a + " reference epoch",
      );
    }
    check(
      "I06",
      s.staging.every(
        (x) =>
          (x.purpose === "prize_h_window" &&
            (task?.kind === "h" ||
              task?.kind === "dream" ||
              (s.window === "H" && s.pendingPrizes.length > 0))) ||
          (x.purpose === "in_use_trainer" &&
            s.stack.some(
              (f) =>
                f.frameId === x.frameId &&
                f.sourceCards.includes(x.card) &&
                f.controller === x.owner &&
                definition(s, x.card).category === "trainer",
            )),
      ) &&
        s.stack.every(
          (f, i) =>
            (next.type === "decision" || (!!task && next.type === "auto_continue")) &&
            f.window === s.window &&
            f.controller === s.current &&
            f.parentFrameId === (s.stack[i - 1]?.frameId ?? null) &&
            f.frameId ===
              (i ? s.stack[i - 1]!.frameId + "." + s.stack[i - 1]!.stepIndex : f.rootActionId) &&
            canonical(f.sourceCards) === canonical(s.stack[0]!.sourceCards) &&
            f.rootActionId === s.stack[0]?.rootActionId &&
            new Set(f.disposedSources.map((x) => x.card)).size === f.disposedSources.length &&
            f.disposedSources.every(
              (x) =>
                !i &&
                (x.destination === "discard" || x.destination === "lost_zone") &&
                !s.staging.some((record) => record.card === x.card) &&
                f.sourceCards.includes(x.card) &&
                (x.destination === "lost_zone"
                  ? s.players[f.controller].lostZone
                  : s.players[f.controller].discard
                ).includes(x.card),
            ) &&
            validPrivateSelection(s, f) &&
            validEvolution(s, f) &&
            (!f.transfer ||
              (f.nodes[f.stepIndex]?.kind === "move_counters" &&
                board(s.players[f.controller]).some(
                  (e) => e.id === f.transfer!.from && e.damageCounters > 0,
                ) &&
                (f.transfer.to === undefined ||
                  board(s.players[other(f.controller)]).some((e) => e.id === f.transfer!.to)))) &&
            f.stepIndex === f.locals.length &&
            (!!f.nodes[f.stepIndex] || task?.kind === "effect") &&
            (i
              ? f.returnTarget === "parent"
              : s.window === "A4"
                ? f.returnTarget === "A4"
                : s.window === "A5"
                  ? f.returnTarget === "A6"
                  : s.window === "M" &&
                    f.returnTarget === "M" &&
                    f.sourceCards.length > 0 &&
                    new Set(f.sourceCards).size === f.sourceCards.length &&
                    f.sourceCards.every(
                      (card) =>
                        (isHandCost(f.nodes[f.stepIndex]) &&
                          s.players[f.controller].hand.includes(card)) ||
                        board(s.players[f.controller]).some(
                          (e) =>
                            e.layers.at(-1)?.card === card ||
                            e.attachments.some((a) => a.card === card),
                        ) ||
                        (s.stadium?.card === card &&
                          s.players[f.controller].stadiumUsed === true) ||
                        s.staging.some((x) => x.card === card && x.frameId === f.frameId) ||
                        f.disposedSources.some((x) => x.card === card),
                    )),
        ) &&
        (next.type === "action"
          ? s.window === "M" &&
            next.seat === s.current &&
            !!s.players.A.active &&
            !!s.players.B.active
          : next.type === "auto_continue"
            ? !!task || (s.window === "S2" && !s.turn)
            : next.type === "decision"
              ? !!task ||
                !!s.progress.interrupted ||
                !!s.stack.length ||
                ["S0", "S4", "S5", "K", "H"].includes(s.window)
              : next.type === "ended" && s.window === "ended"),
      "continuation",
    );
    if (next.type === "decision") {
      const g = next.group;
      const nextSeat = s.extraTurnQueue[0] ?? other(s.current);
      const owner = [nextSeat, other(nextSeat)].find(
        (a) => !s.players[a].active && s.players[a].bench.length,
      );
      // A simultaneous placement group's first seal produces no rule facts.
      const partial = (i: number) => {
        const payload = s.inputs[i]?.payload;
        return (
          payload?.type === "decision" &&
          ["placement", "rps"].includes(payload.decision.kind) &&
          s.receipts[i]?.eventEnd === s.receipts[i - 1]?.eventEnd
        );
      };
      const generation =
        1 + s.inputs.filter((input, i) => input.payload.type === "decision" && !partial(i)).length;
      const expectedSeats = s.pendingOverflows.length
        ? [s.pendingOverflows[0]!.seat]
        : task
          ? task.kind === "rps"
            ? seats
            : [actor(s, task)]
          : s.stack.length
            ? [s.stack.at(-1)!.actor]
            : s.window === "S4"
              ? seats.filter((a) => !s.players[a].active && basics(s, a).length)
              : s.window === "S0"
                ? [s.choiceHolder]
                : s.window === "S5"
                  ? seats.filter((a) => s.players[a].mulliganBonusMax > 0)
                  : [s.pendingOverflows[0]?.seat ?? s.pendingPrizes[0]?.seat ?? owner];
      const opened = s.commitVersion - Number(partial(s.commitVersion - 1));
      check(
        "I08",
        generation === s.generation &&
          opened === g.opened &&
          canonical(expectedSeats) === canonical(g.prompts.map((p) => p.seat)),
        "reconstructed group",
      );
      const answers = s.inputs.slice(g.opened);
      const eligible = g.prompts.every((p) => {
        switch (p.kind) {
          case "rps":
            return task?.kind === "rps";
          case "resolve":
            return !!task && task.kind !== "rps" && task.kind !== "damage_target";
          case "select_target":
            return task?.kind === "damage_target" || !!s.stack.length;
          default:
            return !!s.stack.length;
          case "order":
            return s.window === "S0" && p.seat === (s.random.records[0]?.result ? "A" : "B");
          case "placement":
            return s.window === "S4" && !s.players[p.seat].active && p.options.length > 0;
          case "bonus":
          case "supplement":
            return s.window === "S5" && s.players[p.seat].mulliganBonusMax > 0;
          case "overflow":
            return s.pendingOverflows[0]?.seat === p.seat;
          case "prize":
            return s.pendingPrizes[0]?.seat === p.seat && p.options.length > 0;
          case "promote":
            return !s.pendingPrizes.length && p.seat === owner;
        }
      });
      check(
        "I08",
        eligible &&
          natural(g.opened) &&
          g.opened <= s.commitVersion &&
          answers.length === Object.keys(g.sealed).length &&
          answers.every(
            ({ actorSeat, payload }) =>
              payload.type === "decision" &&
              (actorSeat === "A" || actorSeat === "B") &&
              canonical(g.sealed[actorSeat]) === canonical(payload.decision),
          ) &&
          g.generation === s.generation &&
          new Set(g.prompts.map((p) => p.seat)).size === g.prompts.length &&
          g.prompts.some((p) => !g.sealed[p.seat]) &&
          g.prompts.every(
            (p) =>
              (p.min === undefined || (p.min <= p.max && p.min <= p.options.length)) &&
              canonical(p) === canonical(promptFor(s, p.seat, p.kind)) &&
              (!g.sealed[p.seat] || allowed(p, g.sealed[p.seat]!)),
          ) &&
          Object.keys(g.sealed).every((a) => g.prompts.some((p) => p.seat === a)),
        "prompt authority",
      );
    }
    let rng: RandomState = { source: c.random, cursor: 0, records: [] };
    for (const r of s.random.records)
      rng = consume(rng, r.purpose, Array.isArray(r.result) ? r.result.length : undefined);
    check("I07", canonical(rng) === canonical(s.random), "random ledger");
    check(
      "I10",
      s.commitVersion === s.inputs.length &&
        s.receipts.length === s.commitVersion &&
        s.receipts.every((r, i) => {
          const input = s.inputs[i]!;
          return (
            r.seat === input.actorSeat &&
            r.commandId === input.commandId &&
            r.intent === intent(input) &&
            natural(r.eventEnd) &&
            natural(r.cursor) &&
            r.eventEnd >= (s.receipts[i - 1]?.eventEnd ?? 2) &&
            r.cursor >= (s.receipts[i - 1]?.cursor ?? 1) &&
            r.commitVersion === i + 1
          );
        }) &&
        (s.receipts.at(-1)?.eventEnd ?? 2) === events.length &&
        (s.receipts.at(-1)?.cursor ?? 1) === s.random.cursor,
      "commit boundary",
    );
    const lastReceipt = s.receipts.at(-1);
    if (lastReceipt)
      check(
        "I10",
        lastReceipt.stateDigest === stateDigest(s) &&
          lastReceipt.nextDigest === digest(s.next) &&
          (!s.stack.length ||
            !!task ||
            (next.type === "decision" && next.group.opened === lastReceipt.commitVersion)),
        "commit evidence",
      );
    for (const observer of [
      { role: "spectator" },
      { role: "public_replay" },
      { role: "player", seat: "A" },
      { role: "player", seat: "B" },
    ] as const) {
      const view = canonical(project(s, observer));
      check(
        "I11",
        !Object.keys(s.instances).some((id) => view.includes('"' + id + '"')),
        "internal reference",
      );
    }
    const results = events.filter((e) => e.type === "result");
    const last = events.at(-2);
    check(
      "I12",
      s.result
        ? next.type === "ended" &&
            (s.result.reason === "deck_out"
              ? last?.type === "window" &&
                last.window === "T1" &&
                !s.players[s.current].deck.length &&
                s.result.winner === other(s.current)
              : last?.type === "victory" && victory(last.facts) === s.result.winner) &&
            results.length === 1 &&
            canonical(events.at(-1)) === canonical({ type: "result", result: s.result })
        : !results.length && next.type !== "ended",
      "terminal history",
    );
  } catch {
    errors.push({ code: "I01", detail: "malformed snapshot" });
  }
  return errors;
}
