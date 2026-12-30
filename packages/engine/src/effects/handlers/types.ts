import type { EngineTx } from "../operations.js";
import type { SeatId } from "../../domain/content.js";
import type { InPlayEntityId } from "../../domain/identity.js";
import type { EffectNode, ResolutionFrame, StepResult } from "../../resolution/frame.js";
import type { Decision, Position, PlayerPrompt } from "../../state/model.js";

// Some frame variants share one payload across several discriminants.
type SplitKind<N extends EffectNode, K extends N["kind"] = N["kind"]> = N extends EffectNode
  ? K extends N["kind"]
    ? { [P in keyof N]: P extends "kind" ? K : N[P] }
    : never
  : never;
export type NodeOf<K extends EffectNode["kind"]> = Extract<SplitKind<EffectNode>, { kind: K }>;

export interface EffectPromptContext {
  s: Position;
  frame: ResolutionFrame;
  seat: SeatId;
  actor: SeatId;
  issuing: boolean;
  generation: number;
  base: Pick<PlayerPrompt, "generation" | "seat" | "max">;
}

export interface EffectExecContext {
  tx: EngineTx;
  s: Position;
  frame: ResolutionFrame;
  seat: SeatId;
  prompt: PlayerPrompt | null;
  answer: Decision | undefined;
  result(actualCount: number, extra?: Partial<StepResult>): StepResult;
  child(nodes: EffectNode[], target?: InPlayEntityId, remaining?: InPlayEntityId[]): void;
}

export type EffectPromptMeta =
  | { kind: "prize"; prizeAction: "reveal" | "discard" | "swap_deck_top" }
  | { kind: "reason"; reason: string }
  | { kind: "energy"; energyPrint: string }
  | { kind: "transfer"; transferFrom?: number; transferTo?: number };

export interface EffectHandler<K extends EffectNode["kind"]> {
  readonly kind: K;
  promptActor?(s: Position, frame: ResolutionFrame, node: NodeOf<K>): SeatId;
  prompt?(ctx: EffectPromptContext, node: NodeOf<K>): PlayerPrompt | null;
  execute(ctx: EffectExecContext, node: NodeOf<K>): "yield" | void;
  projectPromptMeta?(
    s: Position,
    frame: ResolutionFrame,
    prompt: PlayerPrompt,
    seat: SeatId,
    node: NodeOf<K>,
  ): EffectPromptMeta | void;
  validateStepState?(s: Position, frame: ResolutionFrame, node: NodeOf<K>): boolean;
}

export function defineHandler<K extends EffectNode["kind"]>(
  kind: K,
  hooks: Omit<EffectHandler<NoInfer<K>>, "kind">,
): EffectHandler<K> {
  return Object.freeze({ kind, ...hooks });
}
