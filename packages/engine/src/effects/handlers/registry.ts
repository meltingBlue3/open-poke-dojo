import type { EffectNode, ResolutionFrame } from "../../resolution/frame.js";
import type { MatchState } from "../../state/model.js";
import { discardPrizeAttachEnergy } from "./prizes.js";
import { moveBasicEnergy, healBench } from "./board-energy.js";
import { shuffleOpponentHandCard, shuffleOpponentHandCards } from "./hand-disruption.js";
import type { EffectHandler, NodeOf } from "./types.js";

const registered = [
  discardPrizeAttachEnergy,
  moveBasicEnergy,
  shuffleOpponentHandCard,
  shuffleOpponentHandCards,
  healBench,
] as const;

export type RegisteredEffectNode = NodeOf<(typeof registered)[number]["kind"]>;

type RegisteredHandler = (typeof registered)[number];
const handlers = new Map<EffectNode["kind"], RegisteredHandler>();

function register(handler: RegisteredHandler) {
  if (handlers.has(handler.kind)) throw Error("duplicate effect handler: " + handler.kind);
  handlers.set(handler.kind, handler);
}

for (const handler of registered) register(handler);

export function getEffectHandler<K extends EffectNode["kind"]>(
  kind: K,
): EffectHandler<K> | undefined {
  // Registration keys each handler by its own discriminant.
  return handlers.get(kind) as unknown as EffectHandler<K> | undefined;
}

export function validateStepState(s: MatchState, frame: ResolutionFrame): boolean {
  if (frame.stepState === undefined) return true;
  const node = frame.nodes[frame.stepIndex];
  if (!node || !frame.stepState || frame.stepState.kind !== node.kind) return false;
  return getEffectHandler(node.kind)?.validateStepState?.(s, frame, node) ?? false;
}
