import type { EffectNode, ResolutionFrame } from "../../resolution/frame.js";
import type { SeatId } from "../../domain/content.js";
import type { MatchState, PlayerPrompt } from "../../state/model.js";
import { discardRecoveryHandler } from "./discard-recovery.js";
import { controlHandlers } from "./control.js";
import { locksModifiersHandlers } from "./locks-modifiers.js";
import { combatBoardHandlers } from "./combat-board.js";
import { discardAttachedEnergy } from "./discard-attached-energy.js";
import { boardTargetsHandlers } from "./board-targets.js";
import { zonesHandHandlers } from "./zones-hand.js";
import { deckSearchHandlers } from "./deck-search.js";
import { discardPrizeAttachEnergy, prizesHandlers } from "./prizes.js";
import { moveBasicEnergy, healBench } from "./board-energy.js";
import { shuffleOpponentHandCard, shuffleOpponentHandCards } from "./hand-disruption.js";
import { energyAttachHandlers } from "./energy-attach.js";
import { evolutionHandlers } from "./evolution.js";
import { counterHandlers } from "./counters.js";
import type { EffectHandler, EffectPromptMeta, NodeOf } from "./types.js";

import { behaviorHandler } from "./behavior.js";

const registered = [
  behaviorHandler,
  discardRecoveryHandler,
  ...energyAttachHandlers,
  ...evolutionHandlers,
  ...counterHandlers,
  ...controlHandlers,
  ...locksModifiersHandlers,
  ...combatBoardHandlers,
  discardAttachedEnergy,
  ...boardTargetsHandlers,
  ...zonesHandHandlers,
  ...deckSearchHandlers,
  ...prizesHandlers,
  discardPrizeAttachEnergy,
  moveBasicEnergy,
  shuffleOpponentHandCard,
  shuffleOpponentHandCards,
  healBench,
] as const;

export type RegisteredEffectNode = NodeOf<(typeof registered)[number]["kind"]>;

type RegisteredHandler = (typeof registered)[number];
type MissingEffectKinds = Exclude<EffectNode["kind"], RegisteredHandler["kind"]>;
const _allEffectHandlersRegistered: [MissingEffectKinds] extends [never] ? true : never = true;
void _allEffectHandlersRegistered;
const handlers = new Map<EffectNode["kind"], RegisteredHandler>();

function register(handler: RegisteredHandler) {
  if (handlers.has(handler.kind)) throw Error("duplicate effect handler: " + handler.kind);
  handlers.set(handler.kind, handler);
}

for (const handler of registered) register(handler);

/** Discriminants from the exhaustive registry, for consumers validating content coverage. */
export const EFFECT_NODE_KINDS = Object.freeze(registered.map((handler) => handler.kind));

export function getEffectHandler<K extends EffectNode["kind"]>(kind: K): EffectHandler<K> {
  // Registration keys each handler by its own discriminant.
  const handler = handlers.get(kind);
  if (!handler) throw Error("unregistered effect handler: " + kind);
  return handler as unknown as EffectHandler<K>;
}

export function validateStepState(s: MatchState, frame: ResolutionFrame): boolean {
  if (frame.stepState === undefined) return true;
  const node = frame.nodes[frame.stepIndex];
  if (!node || !frame.stepState || frame.stepState.kind !== node.kind || !handlers.has(node.kind))
    return false;
  return getEffectHandler(node.kind).validateStepState?.(s, frame, node) ?? false;
}

export function projectEffectPromptMeta(
  s: MatchState,
  frame: ResolutionFrame,
  prompt: PlayerPrompt,
  seat: SeatId,
): EffectPromptMeta | undefined {
  const node = frame.nodes[frame.stepIndex];
  if (!node) return undefined;
  return getEffectHandler(node.kind).projectPromptMeta?.(s, frame, prompt, seat, node) ?? undefined;
}
