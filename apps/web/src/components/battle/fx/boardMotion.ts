import { ENDING_PRIZE_BUDGET_MS } from "../../../hooks/battle/fx/timing";
import type { SeatId } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import type { Flight, Motion, Pulse } from "../../../hooks/battle/fx/motion";
import type { Anchor, Owner } from "../../../hooks/battle/fx/transition";
import { type boardNodes, movementFrames, type Layout } from "./geometry";

type LocalAnimation = { selector?: string; frames: Keyframe[]; duration?: number };
export type MotionHandle = { cancel: () => void; target?: HTMLElement };
export type RevealSpec = {
  frames: Keyframe[];
  duration: number;
  delay: number;
  hand: boolean;
};

const HAND_SLOT_PATTERN = /^(self|opp):hand(\d+)$/;
const DRAW_DURATION_MS = 600;
const ARC_DURATION_MS = 440;
const PRIZE_DURATION_MS = 880;
const MIN_ENDING_PRIZE_MS = 120;

const CARD_REVEAL_FRAMES: Keyframe[] = [
  { opacity: 0 },
  { opacity: 0, offset: 0.65 },
  { opacity: 1 },
];
const HAND_ARC_REVEAL_FRAMES: Keyframe[] = [
  { opacity: 0 },
  { opacity: 0, offset: 0.88 },
  { opacity: 1, offset: 0.94 },
  { opacity: 1 },
];
const HAND_PRIZE_REVEAL_FRAMES: Keyframe[] = [
  { opacity: 0 },
  { opacity: 0, offset: 0.9 },
  { opacity: 1, offset: 0.95 },
  { opacity: 1 },
];

const pop = [
  { scale: 0.75, opacity: 0.5 },
  { scale: 1.06, opacity: 1, offset: 0.55 },
  { scale: 1 },
];
const bounce = [{ scale: 0.86 }, { scale: 1.15 }, { scale: 1 }];

const animations: Partial<Record<Pulse["kind"], LocalAnimation>> = {
  enter: { frames: pop },
  stadium: { frames: [{ scale: "0.68 0.4", opacity: 0.3 }, { scale: 1.05 }, { scale: 1 }] },
  evolve: {
    frames: [
      { scale: 0.94, filter: "brightness(1.8)" },
      { scale: 1.09, filter: "brightness(1.24)" },
      { scale: 1, filter: "none" },
    ],
  },
  status: { selector: ".opd-status-badges", frames: bounce },
  shuffle: {
    frames: [{ rotate: "0deg" }, { rotate: "-7deg" }, { rotate: "6deg" }, { rotate: "0deg" }],
  },
  discard: { frames: bounce, duration: 240 },
  tool: { selector: ".tool-peek", frames: bounce, duration: 240 },
  energy: { selector: ".opd-attachments", frames: bounce, duration: 300 },
};

function isIncomingHandFlight(flight: Flight) {
  if (flight.kind === "draw" || flight.kind === "prize" || flight.kind === "return") return true;
  return flight.kind === "swap" && flight.from !== `${flight.owner}:hand`;
}

function handSlotIndex(anchor: Anchor, owner: Owner) {
  const match = HAND_SLOT_PATTERN.exec(anchor);
  return match && match[1] === owner ? Number(match[2]) : null;
}

function countHandNodes(nodes: ReadonlyMap<Anchor, HTMLElement>, owner: Owner) {
  let count = 0;
  while (nodes.has(`${owner}:hand${count}`)) count++;
  return count;
}

// Map hidden-hand container arrivals (opponent backs or spectator bottom backs)
// onto the concrete newly-visible trailing DOM slots, never masking older backs
// when the rendered stack is already capped (12 desktop / 6 mobile).
export function resolveHandFlights(
  flights: readonly Flight[],
  nodes: ReadonlyMap<Anchor, HTMLElement>,
  envelope: BattleViewEnvelope,
  seat: SeatId,
): Flight[] {
  let next: Flight[] | null = null;
  for (const owner of ["self", "opp"] as const) {
    const ownerSeat: SeatId = owner === "self" ? seat : seat === "A" ? "B" : "A";
    const player = envelope.view.players[ownerSeat];
    if (owner === "self" && player.hand !== null) continue;
    const domCount = countHandNodes(nodes, owner);
    if (!domCount) continue;
    const used = new Set<number>();
    const containerIndices: number[] = [];
    let totalIncoming = 0;
    flights.forEach((flight, index) => {
      if (flight.owner !== owner || !isIncomingHandFlight(flight)) return;
      totalIncoming++;
      const slot = handSlotIndex(flight.to, owner);
      if (slot !== null) used.add(slot);
      else if (flight.to === `${owner}:hand`) containerIndices.push(index);
    });
    if (!containerIndices.length) continue;
    let cursor = Math.max(0, player.handCount - totalIncoming);
    for (const flightIndex of containerIndices) {
      while (used.has(cursor)) cursor++;
      if (cursor >= domCount) break;
      next ??= [...flights];
      next[flightIndex] = { ...flights[flightIndex]!, to: `${owner}:hand${cursor}` };
      used.add(cursor);
      cursor++;
    }
  }
  return next ?? [...flights];
}

export function revealTiming(flight: Flight, ending: boolean): RevealSpec | null {
  if (flight.kind === "opening") {
    return { frames: CARD_REVEAL_FRAMES, duration: 540, delay: 0, hand: false };
  }
  if (flight.kind === "reveal") {
    return { frames: CARD_REVEAL_FRAMES, duration: PRIZE_DURATION_MS, delay: 0, hand: false };
  }
  if (!isIncomingHandFlight(flight) || handSlotIndex(flight.to, flight.owner) === null) {
    return null;
  }
  const delay = flight.delay ?? 0;
  if (flight.kind === "draw") {
    return { frames: HAND_ARC_REVEAL_FRAMES, duration: DRAW_DURATION_MS, delay, hand: true };
  }
  if (flight.kind === "prize") {
    const duration = ending
      ? Math.max(MIN_ENDING_PRIZE_MS, ENDING_PRIZE_BUDGET_MS - delay)
      : PRIZE_DURATION_MS;
    return { frames: HAND_PRIZE_REVEAL_FRAMES, duration, delay, hand: true };
  }
  return { frames: HAND_ARC_REVEAL_FRAMES, duration: ARC_DURATION_MS, delay, hand: true };
}

function collectPendingReveals(
  flights: readonly Flight[],
  nodes: ReturnType<typeof boardNodes>,
  ending: boolean,
) {
  const reveals = new Map<HTMLElement, RevealSpec>();
  for (const flight of flights) {
    const spec = revealTiming(flight, ending);
    if (!spec) continue;
    const card = nodes.get(flight.to);
    if (!card) continue;
    const existing = reveals.get(card);
    if (!existing || spec.delay + spec.duration >= existing.delay + existing.duration) {
      reveals.set(card, spec);
    }
  }
  return reveals;
}

function startReveal(card: HTMLElement, spec: RevealSpec, speed: number): MotionHandle | null {
  if (typeof card.animate !== "function") return null;
  if (spec.hand) card.dataset.fxPending = "true";
  const clearPending = () => {
    if (spec.hand) delete card.dataset.fxPending;
  };
  const animation = card.animate(spec.frames, {
    duration: spec.duration * speed,
    delay: spec.delay * speed,
    fill: "backwards",
  });
  animation.onfinish = clearPending;
  animation.oncancel = clearPending;
  return {
    target: card,
    cancel: () => {
      clearPending();
      animation.cancel();
    },
  };
}

function startMoves(
  moves: Motion["moves"],
  nodes: ReturnType<typeof boardNodes>,
  first: Layout,
  last: Layout,
  speed: number,
  running: MotionHandle[],
) {
  for (const { from, to } of moves) {
    const before = first.boxes.get(from);
    const after = last.boxes.get(to);
    const card = nodes.get(to);
    if (!card || !before || !after?.width || typeof card.animate !== "function") continue;
    const exchange = moves.some((other) => other.from === to && other.to === from);
    const animation = card.animate(movementFrames(before, after, last.scale, exchange), {
      duration: 420 * speed,
      easing: exchange ? "cubic-bezier(.32,.08,.25,1)" : "cubic-bezier(.2,.75,.22,1)",
    });
    running.push({ cancel: () => animation.cancel() });
  }
}

function startPulses(
  pulses: readonly Pulse[],
  nodes: ReturnType<typeof boardNodes>,
  speed: number,
  running: MotionHandle[],
) {
  for (const pulse of pulses) {
    const rule = animations[pulse.kind];
    const at = nodes.get(pulse.at);
    if (!rule || !at) continue;
    const el = rule.selector ? at.querySelector(rule.selector) : at;
    if (!el || typeof el.animate !== "function") continue;
    const animation = el.animate(rule.frames, {
      duration: (rule.duration ?? 500) * speed,
      delay: (pulse.delay ?? 0) * speed,
      easing: "cubic-bezier(.22,.7,.32,1)",
    });
    running.push({ cancel: () => animation.cancel() });
  }
}

export function playBoardMotion(
  motion: Motion,
  nodes: ReturnType<typeof boardNodes>,
  first: Layout,
  last: Layout,
  speed: number,
  ending = false,
): MotionHandle[] {
  const running: MotionHandle[] = [];
  if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return running;

  for (const [card, spec] of collectPendingReveals(motion.flights, nodes, ending)) {
    const handle = startReveal(card, spec, speed);
    if (handle) running.push(handle);
  }
  startMoves(motion.moves, nodes, first, last, speed, running);
  startPulses(motion.pulses, nodes, speed, running);
  return running;
}
