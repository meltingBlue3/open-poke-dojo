import type { SeatId } from "../../domain/content.js";
import type { InPlayEntityId } from "../../domain/identity.js";
import type { EffectNode, ResolutionFrame, StepResult } from "../../resolution/frame.js";
import type { Decision, MatchState, PlayerPrompt } from "../../state/model.js";
import type { Mutation } from "../mutate.js";

export type NodeOf<K extends EffectNode["kind"]> = Extract<EffectNode, { kind: K }>;

export interface EffectPromptContext {
  s: MatchState;
  frame: ResolutionFrame;
  seat: SeatId;
  issuing: boolean;
  generation: number;
  base: Pick<PlayerPrompt, "generation" | "seat" | "max">;
}

export interface EffectExecContext {
  m: Mutation;
  s: MatchState;
  frame: ResolutionFrame;
  seat: SeatId;
  prompt: PlayerPrompt | null;
  answer: Decision | undefined;
  result(actualCount: number, extra?: Partial<StepResult>): StepResult;
  child(nodes: EffectNode[], target?: InPlayEntityId, remaining?: InPlayEntityId[]): void;
}

export interface EffectHandler<K extends EffectNode["kind"]> {
  readonly kind: K;
  prompt?(ctx: EffectPromptContext, node: NodeOf<K>): PlayerPrompt | null;
  execute(ctx: EffectExecContext, node: NodeOf<K>): void;
  validateStepState?(s: MatchState, frame: ResolutionFrame, node: NodeOf<K>): boolean;
}
