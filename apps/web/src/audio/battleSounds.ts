import { createContext } from "react";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import type { Motion } from "../hooks/battle/fx/motion";
import type { Transition } from "../hooks/battle/fx/transition";

export type BattleSound = "hit" | "coin" | "shuffle" | "place" | "draw" | "energy";
export type PlayBattleSounds = (sounds: BattleSound[], speed: number) => void;
export const BattleAudioContext = createContext<PlayBattleSounds>(() => {});

// A single order decision can deal and enter placement in one response.
// Use the projected first player, since intermediate windows may never render.
export function setupSounds(
  before: BattleViewEnvelope | undefined,
  after: BattleViewEnvelope,
): BattleSound[] {
  if (after.observerRole.role === "public_replay") return [];
  if (before?.matchId !== after.matchId) return after.prompt?.kind === "order" ? ["coin"] : [];
  if (after.view.mulligans.length > before.view.mulligans.length) return ["shuffle", "draw"];
  if (!before.view.firstPlayer && after.view.firstPlayer) return ["draw"];
  return [];
}

// Share the board's projected events and movements. Group each kind once per
// resolution, even for a full hand redraw, several coins or a multi-target hit.
export function battleSounds(tx: Transition, motion: Motion, submitted: boolean): BattleSound[] {
  if (tx.envelope.observerRole.role === "public_replay") return [];
  if (!tx.sameSeat && !(submitted && tx.envelope.mode === "solo_mirror")) return [];
  const sounds = new Set<BattleSound>();
  for (const event of tx.events) {
    if (event.type === "damage" && event.D6 > 0) sounds.add("hit");
    if (event.type === "coinFlipped" && event.flips.length) sounds.add("coin");
    if (event.type === "deckShuffled") sounds.add("shuffle");
    if (event.type === "trainerUsed" && event.prints.length) sounds.add("place");
  }
  for (const { kind } of motion.pulses) {
    if (kind === "enter" || kind === "evolve") sounds.add("place");
  }
  for (const { kind } of motion.flights) {
    // A pulse alone can mean more units from an existing attachment.
    if (kind === "energy" || kind === "draw") sounds.add(kind);
  }
  return [...sounds];
}
