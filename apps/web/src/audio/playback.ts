import { CONTACT_MS } from "../hooks/battle/fx/combat";
import type { BattleCue, BattleSound } from "./battleSounds";

export interface Playback {
  sound: BattleSound;
  delay: number;
  rate: number;
  level: number;
}

export const gainForDb = (db: number) => 10 ** (db / 20);
const pitch = (cents: number) => 2 ** (cents / 1200);

function impact(damage: number) {
  if (damage <= 30) return { cents: 140, db: -3 };
  if (damage >= 150) return { cents: -160, db: 1.5 };
  return { cents: 0, db: 0 };
}

// Keep timing in seconds on the audio clock. Draws share one pitch offset
// so the ascending contour survives jitter, even with fast board animations.
export function playbackPlan(cues: BattleCue[], speed: number, random = Math.random): Playback[] {
  const plan: Playback[] = [];
  const jitter = (range: number) => (2 * random() - 1) * range;
  const contact = (CONTACT_MS * speed) / 1000;
  let nextPrize = cues.includes("ko") ? contact + 0.17 : 0;
  for (const [index, cue] of cues.entries()) {
    const delay = index * 0.095 * speed;
    if (typeof cue === "string") {
      const vary = cue === "coin" || cue === "place";
      const at = cue === "evolve" ? 0 : cue === "ko" ? contact : delay;
      const db = vary ? jitter(1.2) : cue === "turn" ? -1.5 : 0;
      plan.push({
        sound: cue,
        delay: at,
        rate: vary ? pitch(jitter(50)) : 1,
        level: gainForDb(db),
      });
    } else if (cue.kind === "hit") {
      const { cents, db } = impact(cue.damage);
      plan.push({
        sound: "hit",
        delay: Math.max(0, contact - 0.02),
        rate: pitch(cents + jitter(50)),
        level: gainForDb(db + jitter(1.2)),
      });
    } else if (cue.kind === "prize") {
      plan.push({
        sound: "prize",
        delay: nextPrize,
        rate: pitch(100 * (cue.ordinal - 1)),
        level: 1,
      });
      nextPrize += 0.125;
    } else {
      const cents = jitter(50);
      for (let i = 0; i < cue.count; i++) {
        plan.push({
          sound: "draw",
          delay: delay + i * 0.055,
          rate: pitch(cents + 45 * i),
          level: gainForDb(jitter(1.2)) / Math.sqrt(Math.min(cue.count, 3)),
        });
      }
    }
  }
  return plan;
}
