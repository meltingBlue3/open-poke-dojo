import type { ProjectedEvent } from "@open-poke-dojo/protocol";
import type { Flight, Motion } from "./motion";
import { relative, type Anchor, type Side, type Transition } from "./transition";

function subtractPrints(source: readonly string[], remove: readonly string[]) {
  const pool = [...remove];
  return source.filter((print) => {
    const idx = pool.indexOf(print);
    if (idx < 0) return true;
    pool.splice(idx, 1);
    return false;
  });
}

// References rotate together after a shuffle or hand mutation. Compare visible multiplicities
// instead of treating every rotated reference as another draw.
function handGains({ before, after, owner }: Side, removedPrints: readonly string[] = []) {
  if (owner !== "self" || !before.hand || !after.hand) return [];
  const previous = subtractPrints(
    before.hand.map((c) => c.print),
    removedPrints,
  );
  return after.hand.flatMap(({ print }, index) => {
    const old = previous.indexOf(print);
    if (old < 0) return [{ print, index }];
    previous.splice(old, 1);
    return [];
  });
}

function nonHandDiscardPool(tx: Transition, side: Side, spentPrints: readonly string[]) {
  const pool: string[] = [];
  for (const { entity } of side.removed) {
    pool.push(...entity.forms.flat(), ...entity.attachments);
  }
  for (const { from, entity } of side.field) {
    if (!from) continue;
    pool.push(...subtractPrints(from.entity.attachments, entity.attachments));
  }
  const oldStadium = tx.previous.view.stadium;
  const nextStadium = tx.envelope.view.stadium;
  if (
    oldStadium?.owner === side.seat &&
    (oldStadium.print !== nextStadium?.print || oldStadium.owner !== nextStadium?.owner)
  ) {
    pool.push(oldStadium.print);
  }
  const prevStaged = tx.previous.view.staging
    .filter((item) => item.seat === side.seat)
    .map((item) => item.print);
  const nextStaged = tx.envelope.view.staging
    .filter((item) => item.seat === side.seat)
    .map((item) => item.print);
  pool.push(...subtractPrints(prevStaged, nextStaged));
  // A trainer played and disposed in the same step is already accounted for by spent.
  pool.push(...subtractPrints(spentPrints, nextStaged));
  return pool;
}

interface DrawPlan {
  count: number;
  revealAll: boolean;
  gains: { print: string; index: number }[];
}

function isHandToDeckRedraw(params: {
  tx: Transition;
  side: Side;
  shuffled: boolean;
  swapped: boolean;
  spent: number;
  prizes: number;
  returned: number;
  extraDiscardCount: number;
  gainsCount: number;
}) {
  const { tx, side, shuffled, swapped, spent, prizes, returned, extraDiscardCount, gainsCount } =
    params;
  const { before, after } = side;
  if (swapped || after.handCount <= 0 || extraDiscardCount > 0) return false;
  if (after.discard.length < before.discard.length) return false;
  const dDeck = after.deck - before.deck;
  if (dDeck < 0) return false;
  const remainingHand = before.handCount - spent;
  const netHandToDeck = remainingHand - after.handCount + prizes + returned;
  if (netHandToDeck !== dDeck) return false;
  if (dDeck > 0) return remainingHand > 0;
  // Deck count is unchanged (e.g. Judge / Marnie / Iono 4 -> 4): require an active
  // redraw signal so a bare deckShuffled or failed deck search emits 0 draws.
  const anyTrainerUsed = tx.events.some((e) => e.type === "trainerUsed");
  if (shuffled) return anyTrainerUsed || gainsCount > 0;
  return gainsCount > 0 && prizes === 0 && returned === 0;
}

function resolveDrawPlan(
  tx: Transition,
  side: Side,
  events: ProjectedEvent[],
  prizes: number,
  shuffled: boolean,
): DrawPlan {
  const { before, after } = side;
  const swapped = events.some((e) => e.type === "handDeckTopSwapped");
  const returned = events.filter((e) => e.type === "returned").length;
  const spentPrints = events.flatMap((ev) => (ev.type === "trainerUsed" ? ev.prints : []));
  const discardPrints = events.flatMap((ev) => (ev.type === "cardsDiscarded" ? ev.prints : []));
  const extraDiscards = subtractPrints(discardPrints, nonHandDiscardPool(tx, side, spentPrints));
  const spent = spentPrints.length;
  const out = before.deck - after.deck;

  if (out <= 0) {
    const gains = handGains(side, spentPrints);
    const redraw = isHandToDeckRedraw({
      tx,
      side,
      shuffled,
      swapped,
      spent,
      prizes,
      returned,
      extraDiscardCount: extraDiscards.length,
      gainsCount: gains.length,
    });
    return redraw
      ? { count: after.handCount, revealAll: true, gains }
      : { count: 0, revealAll: false, gains: [] };
  }

  const rawGains = handGains(side);
  const netHand = after.handCount - before.handCount - prizes - returned;
  const lostCount = events.reduce(
    (n, ev) => (ev.type === "cardsLost" ? n + ev.prints.length : n),
    0,
  );
  const deckMill =
    extraDiscards.length > 0 &&
    spent === 0 &&
    netHand === 0 &&
    rawGains.length <= prizes + returned &&
    extraDiscards.length + lostCount >= out;
  const handDiscards = deckMill ? [] : extraDiscards;
  const handDiscardsCount = Math.min(handDiscards.length, Math.max(0, before.handCount - spent));
  const gains =
    handDiscards.length || spent ? handGains(side, [...spentPrints, ...handDiscards]) : rawGains;
  const handGainCount = after.handCount - before.handCount + spent + handDiscardsCount;
  const fullRedraw =
    out === after.handCount &&
    handDiscardsCount > 0 &&
    handDiscardsCount + spent >= before.handCount;
  const handDelta = fullRedraw ? out : Math.max(gains.length, handGainCount);
  const count = Math.max(0, Math.min(out, handDelta - prizes - returned, after.handCount));
  return { count, revealAll: fullRedraw, gains };
}

function prizeMotion(tx: Transition, side: Side, motion: Motion) {
  const { before, after, owner } = side;
  const taken = before.prizes.flatMap((has, i) => (has && !after.prizes[i] ? [i] : []));
  after.faceUpPrizes.forEach((print, i) => {
    if (!print || before.faceUpPrizes[i] === print) return;
    const at = `${owner}:prize${i}` as const;
    // Revealing a prize leaves it on the mat. A picker origin would send the
    // card across the attacker when a mirror game changes perspective.
    motion.flights.push({ kind: "reveal", from: at, to: at, owner, print });
  });
  const gained = after.handCount - before.handCount;
  if (!taken.length || gained <= 0 || tx.previous.view.promptMeta?.prizeAction) return 0;
  const choice = tx.command?.kind === "prize" && "slots" in tx.command ? tx.command.slots : taken;
  const order =
    choice.length === taken.length && choice.every((i) => taken.includes(i)) ? choice : taken;
  const visible = handGains(side);
  const count = Math.min(taken.length, gained);
  for (const [i, slot] of order.slice(0, count).entries()) {
    const card = visible.length === taken.length ? visible[i] : undefined;
    motion.flights.push({
      kind: "prize",
      owner,
      from: `${owner}:prize${slot}`,
      previous: true,
      to: card ? `${owner}:hand${card.index}` : `${owner}:hand`,
      print: before.faceUpPrizes[slot] ?? card?.print,
      delay: i * 60,
    });
  }
  return count;
}

function drawMotion(tx: Transition, side: Side, motion: Motion) {
  const { owner, seat, before, after } = side;
  const events = tx.events.filter((e) => e.seat === seat);
  const shuffled = events.some((e) => e.type === "deckShuffled");
  if (shuffled) {
    motion.pulses.push({ kind: "shuffle", at: `${owner}:deck`, text: "洗牌" });
  }
  const prizes = prizeMotion(tx, side, motion);
  const { count, revealAll, gains } = resolveDrawPlan(tx, side, events, prizes, shuffled);
  if (count <= 0) return;
  const turnDraw =
    !before.hand &&
    count === 1 &&
    after.handCount === before.handCount + 1 &&
    tx.previous.view.turn !== tx.envelope.view.turn &&
    tx.envelope.view.current === seat;
  for (let i = 0; i < count; i++) {
    const index = after.handCount - count + i;
    const visible = owner === "self" && (revealAll || turnDraw) ? after.hand?.[index] : null;
    const card = visible ? { print: visible.print, index } : gains.at(i - count);
    motion.flights.push({
      kind: "draw",
      owner,
      from: `${owner}:deck`,
      to: card ? `${owner}:hand${card.index}` : `${owner}:hand`,
      print: card?.print,
      delay: Math.min(500, i * 50),
    });
  }
}

function stadiumMotion(tx: Transition, motion: Motion) {
  const old = tx.previous.view.stadium;
  const next = tx.envelope.view.stadium;
  if (old?.print !== next?.print || old?.owner !== next?.owner) {
    if (old) {
      const owner = relative(old.owner, tx.seat);
      const prior = tx.previous.view.players[old.owner].lostZone.length;
      const lost = tx.envelope.view.players[old.owner].lostZone.slice(prior).includes(old.print);
      motion.flights.push({
        kind: "stadium",
        from: "stadium",
        to: `${owner}:${lost ? "lost" : "discard"}`,
        print: old.print,
        owner,
        previous: true,
      });
    }
    if (next) motion.pulses.push({ kind: "stadium", at: "stadium" });
  }
  if (next && tx.sides.some((s) => s.after.stadiumUsed && !s.before.stadiumUsed)) {
    motion.pulses.push({
      kind: "ability",
      at: "stadium",
      text: tx.catalog[next.print]?.name ?? "竞技场",
    });
  }
}

function trainerMotion(tx: Transition, side: Side, motion: Motion) {
  if (side.owner !== "self") return;
  for (const event of tx.events) {
    if (event.seat !== side.seat || event.type !== "trainerUsed") continue;
    const print = event.prints[0];
    if (!print) continue;
    const subtype = tx.catalog[print]?.subtype;
    if (subtype === "pokemon_tool" || subtype === "stadium") continue;
    const staged = tx.envelope.view.staging.some((v) => v.seat === side.seat && v.print === print);
    const lost =
      !staged &&
      (tx.events.some(
        (ev) => ev.seat === side.seat && ev.type === "cardsLost" && ev.prints.includes(print),
      ) ||
        side.after.lostZone.slice(side.before.lostZone.length).includes(print));
    motion.flights.push({
      kind: "trainer",
      owner: "self",
      from: "self:hand",
      to: staged ? "center" : lost ? "self:lost" : "self:discard",
      print,
    });
    if (lost && !motion.pulses.some((p) => p.at === "self:lost")) {
      motion.pulses.push({ kind: "lost", at: "self:lost", delay: 300 });
    }
  }
}

function sourceOf(side: Side, print: string, fallback: Anchor): Anchor {
  const departed = side.removed.find(
    (x) => x.entity.forms.flat().includes(print) || x.entity.attachments.includes(print),
  );
  if (departed) return departed.at;
  const copies = (cards: string[]) => cards.filter((p) => p === print).length;
  const host = side.field.find(
    (item) => item.from && copies(item.from.entity.attachments) > copies(item.entity.attachments),
  );
  return host?.from?.at ?? fallback;
}

function transferOrigin(side: Side, motion: Motion, print: string): Anchor {
  const { before, after, owner } = side;
  const slot = before.prizes.findIndex((has, i) => has && !after.prizes[i]);
  if (slot >= 0 && !motion.flights.some((f) => f.owner === owner && f.kind === "prize"))
    return `${owner}:prize${slot}`;
  if (
    before.discard.filter((p) => p === print).length >
    after.discard.filter((p) => p === print).length
  )
    return `${owner}:discard`;
  const leftDeck = motion.flights.filter((f) => f.from === `${owner}:deck`).length;
  if (before.deck - after.deck > leftDeck && before.handCount <= after.handCount)
    return `${owner}:deck`;
  return `${owner}:hand`;
}

function zoneTransfers(tx: Transition, side: Side, motion: Motion) {
  const { owner } = side;
  // A discarded trainer, outgoing stadium or entire KO stack already has its own flight.
  const animated = motion.flights
    .filter((f) => f.owner === owner)
    .flatMap((f) => {
      if (f.kind !== "knockout")
        return f.print && ["trainer", "stadium"].includes(f.kind) ? [f.print] : [];
      const old = side.removed.find((x) => x.at === f.from)?.entity;
      return old ? [...old.forms.flat(), ...old.attachments] : [];
    });
  for (const event of tx.events) {
    if (event.seat !== side.seat) continue;
    if (event.type === "handDeckTopSwapped") {
      motion.flights.push(
        { kind: "swap", owner, from: `${owner}:hand`, to: `${owner}:deck` },
        { kind: "swap", owner, from: `${owner}:deck`, to: `${owner}:hand`, delay: 90 },
      );
    } else if (event.type === "returned") {
      const from = sourceOf(side, event.print, `${owner}:discard`);
      motion.flights.push({
        kind: "return",
        owner,
        print: event.print,
        previous: true,
        from,
        to: `${owner}:hand`,
      });
    } else if (event.type === "cardsDiscarded" || event.type === "cardsLost") {
      const kind = event.type === "cardsDiscarded" ? "discard" : "lost";
      const to = `${owner}:${kind}` as const;
      if (!motion.pulses.some((p) => p.at === to)) motion.pulses.push({ kind, at: to, delay: 300 });
      transferCards({ prints: event.prints, side, animated, motion, kind, to, tx });
    }
  }
}

interface TransferCardsParams {
  prints: readonly string[];
  side: Side;
  animated: string[];
  motion: Motion;
  kind: "discard" | "lost";
  to: Anchor;
  tx: Transition;
}

function transferCards({ prints, side, animated, motion, kind, to, tx }: TransferCardsParams) {
  const { owner } = side;
  for (const [index, print] of prints.entries()) {
    const skip = animated.indexOf(print);
    if (skip >= 0) {
      animated.splice(skip, 1);
      continue;
    }
    const staged = tx.previous.view.staging.some(
      (item) => item.seat === side.seat && item.print === print,
    );
    const from = staged ? "center" : sourceOf(side, print, transferOrigin(side, motion, print));
    const flight: Flight = {
      kind,
      owner,
      from,
      to,
      print,
      previous: true,
      delay: Math.min(index * 45, 360),
    };
    motion.flights.push(flight);
  }
}

export function zoneMotion(tx: Transition, motion: Motion) {
  stadiumMotion(tx, motion);
  for (const side of tx.sides) {
    drawMotion(tx, side, motion);
    trainerMotion(tx, side, motion);
    zoneTransfers(tx, side, motion);
  }
}
