import type { Motion, Pulse } from "../../../hooks/battle/fx/motion";
import { type boardNodes, movementFrames, type Layout } from "./geometry";

type LocalAnimation = { selector?: string; frames: Keyframe[]; duration?: number };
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

export function playBoardMotion(
  motion: Motion,
  nodes: ReturnType<typeof boardNodes>,
  first: Layout,
  last: Layout,
  speed: number,
) {
  const running: Animation[] = [];
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return running;
  for (const { kind, to } of motion.flights) {
    if (kind !== "opening" && kind !== "reveal") continue;
    const card = nodes.get(to);
    if (card)
      running.push(
        card.animate([{ opacity: 0 }, { opacity: 0, offset: 0.65 }, { opacity: 1 }], {
          duration: (kind === "reveal" ? 880 : 500) * speed,
        }),
      );
  }
  for (const { from, to } of motion.moves) {
    const before = first.boxes.get(from);
    const after = last.boxes.get(to);
    const card = nodes.get(to);
    if (!card || !before || !after?.width) continue;
    const exchange = motion.moves.some((other) => other.from === to && other.to === from);
    running.push(
      card.animate(movementFrames(before, after, last.scale, exchange), {
        duration: 420 * speed,
        easing: exchange ? "cubic-bezier(.32,.08,.25,1)" : "cubic-bezier(.2,.75,.22,1)",
      }),
    );
  }

  for (const pulse of motion.pulses) {
    const rule = animations[pulse.kind];
    const at = nodes.get(pulse.at);
    if (!rule || !at) continue;
    const el = rule.selector ? at.querySelector(rule.selector) : at;
    if (!el) continue;
    running.push(
      el.animate(rule.frames, {
        duration: (rule.duration ?? 500) * speed,
        delay: (pulse.delay ?? 0) * speed,
        easing: "cubic-bezier(.22,.7,.32,1)",
      }),
    );
  }
  return running;
}
