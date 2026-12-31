import { createContext } from "react";
import type { BattleViewEnvelope, MatchResultSummary } from "@open-poke-dojo/protocol";
import type { Motion } from "../hooks/battle/fx/motion";
import type { Transition } from "../hooks/battle/fx/transition";

type SimpleSound = "place" | "coin" | "shuffle" | "energy" | "evolve" | "ko" | "turn";
export type ResultSound = "victory" | "defeat";
export type BattleSound = SimpleSound | ResultSound | "hit" | "prize" | "draw";
export type BattleCue =
  | SimpleSound
  | { kind: "hit"; damage: number }
  | { kind: "prize"; ordinal: number }
  | { kind: "draw"; count: number };
export type PlayBattleSounds = (sounds: BattleCue[], speed: number) => void;
export const BattleAudioContext = createContext<PlayBattleSounds>(() => {});

function draws(count: number): BattleCue {
  return { kind: "draw", count: Math.min(4, count) };
}

// The order decision can deal and enter placement in a single response.
export function setupSounds(
  before: BattleViewEnvelope | undefined,
  after: BattleViewEnvelope,
): BattleCue[] {
  if (after.observerRole.role === "public_replay") return [];
  if (before?.matchId !== after.matchId) return after.prompt?.kind === "order" ? ["coin"] : [];
  if (after.view.mulligans.length > before.view.mulligans.length) return ["shuffle", draws(7)];
  if (!before.view.firstPlayer && after.view.firstPlayer) return [draws(7)];
  return [];
}

// The final view and the result summary can arrive in either order. Double-sided
// play uses seat A for the result, just like the record in remoteResult.
export function resultSound(
  envelope: BattleViewEnvelope,
  summary: Pick<MatchResultSummary, "matchId" | "winner"> | null,
): ResultSound | null {
  const { observerRole, matchId, mode, view } = envelope;
  if (observerRole.role !== "player") return null;
  const winner = summary?.matchId === matchId ? summary.winner : view.result?.winner;
  if (!winner || winner === "draw") return null;
  return winner === (mode === "solo_mirror" ? "A" : observerRole.seat) ? "victory" : "defeat";
}

function eventSounds({ events }: Transition): BattleCue[] {
  const sounds = new Set<SimpleSound>();
  let damage = 0;
  for (const event of events) {
    if (event.type === "damage") damage = Math.max(damage, event.D6);
    if (event.type === "coinFlipped" && event.flips.length) sounds.add("coin");
    if (event.type === "deckShuffled") sounds.add("shuffle");
    if (event.type === "trainerUsed" && event.prints.length) sounds.add("place");
  }
  return damage > 0 ? [{ kind: "hit", damage }, ...sounds] : [...sounds];
}

function prizeSounds(tx: Transition, motion: Motion): BattleCue[] {
  const sounds: BattleCue[] = [];
  for (const { owner, before } of tx.sides) {
    // Only a flight to hand counts. Reveal, discard and swap have no prize cue.
    let ordinal = before.prizes.filter((present) => !present).length;
    for (const flight of motion.flights) {
      if (flight.kind === "prize" && flight.owner === owner) {
        sounds.push({ kind: "prize", ordinal: Math.min(6, ++ordinal) });
      }
    }
  }
  return sounds;
}

export function battleSounds(
  tx: Transition,
  motion: Motion,
  submitted: boolean,
  turn: boolean,
): BattleCue[] {
  const { observerRole, view } = tx.envelope;
  if (observerRole.role === "public_replay") return [];
  if (!tx.sameSeat && !(submitted && tx.envelope.mode === "solo_mirror")) return [];
  const sounds = new Set(eventSounds(tx));
  for (const { kind } of motion.pulses) {
    if (kind === "enter") sounds.add("place");
    if (kind === "evolve") sounds.add("evolve");
  }
  let count = 0;
  for (const { kind } of motion.flights) {
    if (kind === "knockout") sounds.add("ko");
    // A pulse alone can mean extra units from an existing attachment.
    if (kind === "energy") sounds.add("energy");
    if (kind === "draw") count++;
  }
  for (const prize of prizeSounds(tx, motion)) sounds.add(prize);
  if (count) sounds.add(draws(count));
  if (turn && observerRole.role === "player" && view.current === observerRole.seat)
    sounds.add("turn");
  return [...sounds];
}
