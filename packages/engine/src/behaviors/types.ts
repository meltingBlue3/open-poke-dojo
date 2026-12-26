import type { AttackSlotDefinition, CardDefinition, SeatId } from "../domain/content.js";
import type { CardInstanceId, InPlayEntityId } from "../domain/identity.js";
import type {
  EffectExecContext,
  EffectPromptContext,
  EffectPromptMeta,
} from "../effects/handlers/types.js";
import type { Task } from "../resolution/progress.js";
import type { EffectNode, ResolutionFrame, StepResult } from "../resolution/frame.js";
import type { Position, Action, InPlayEntityRecord, PlayerPrompt } from "../state/model.js";

export type BehaviorParams = Record<string, string | number | boolean>;
export type BehaviorState = Readonly<Position>;
export type BorrowedSlot = { source: CardInstanceId; slot: string };
export type ExtraAttack = AttackSlotDefinition & { grant: null; borrowed: BorrowedSlot };

/** Synchronous commands only. The transaction, writable state and frame stay private. */
export interface BehaviorMutation {
  draw(seat: SeatId, source: "opening" | "bonus" | "T1" | "effect", count: number): void;
  discard(cards: CardInstanceId[], cost?: boolean, lost?: boolean, seat?: SeatId): void;
  attach(ref: string, target: number): void;
  attachmentEffect(node: Extract<EffectNode, { kind: "attach_discard" | "detach" }>): 0 | 1;
  discardTop(seat: SeatId, count: number): number;
  inspectRivalHand(seat?: SeatId): void;
  putHandCardBottom(seat: SeatId, card: CardInstanceId): void;
  swapPrizeWithDeckTop(seat: SeatId, slot: number): void;
  pause(task: Task): void;
  complete(result: StepResult): void;
  pushFrame(
    nodes: EffectNode[],
    sourceCards: CardInstanceId[],
    returnTarget: ResolutionFrame["returnTarget"],
    iterationTarget?: InPlayEntityId,
    remainingIterationTargets?: InPlayEntityId[],
  ): void;
  flip(purpose: string): boolean;
  healEntity(seat: SeatId, target: InPlayEntityId, amount: number): number;
  detachAttachment(seat: SeatId, target: InPlayEntityId, index: number, lost?: boolean): void;
  removeEntity(
    seat: SeatId,
    target: InPlayEntityId,
    destination: "discard" | "hand" | "deck" | "lost_zone",
  ): { blocked: boolean };
  countersOn(seat: SeatId, target: InPlayEntityId, count: number): void;
  setStepState(data: Record<string, unknown>): void;
}
export type BehaviorEffectExecContext = Omit<EffectExecContext, "tx" | "s" | "frame"> & {
  m: BehaviorMutation;
  s: BehaviorState;
  frame: Readonly<ResolutionFrame>;
};
export interface BehaviorMainContext {
  s: BehaviorState;
  m: BehaviorMutation;
  seat: SeatId;
  afterEffect(): void;
}

/** Hooks are synchronous; persist progress only via m.setStepState(), never in closures. */
export interface CardBehavior {
  readonly id: string;
  /** Lower priorities execute first; ties use the ID's standard lexical order. */
  readonly priority?: number;
  rewriteCard?(s: BehaviorState, seat: SeatId, def: CardDefinition): CardDefinition;
  extraAttacks?(s: BehaviorState, entity: InPlayEntityRecord): ExtraAttack[];
  resolveBorrowedAttack?(
    s: BehaviorState,
    attackId: string,
    copied: BorrowedSlot,
  ): { declared: AttackSlotDefinition; body: AttackSlotDefinition } | undefined;
  legalMainActions?(
    s: BehaviorState,
    seat: SeatId,
    ctx: { handPlayLocked: boolean; remainingHP: (e: InPlayEntityRecord) => number },
  ): Action[];
  executeMainAction?(ctx: BehaviorMainContext, action: Action): boolean;
  canAttackAgain?(s: BehaviorState, entity: InPlayEntityRecord): boolean;
  canExecuteEffect?(
    s: BehaviorState,
    seat: SeatId,
    source: CardInstanceId | undefined,
    params?: BehaviorParams,
  ): boolean;
  effectPromptActor?(
    s: BehaviorState,
    frame: Readonly<ResolutionFrame>,
    params?: BehaviorParams,
  ): SeatId;
  effectPrompt?(ctx: EffectPromptContext, params?: BehaviorParams): PlayerPrompt | null;
  effectExecute?(ctx: BehaviorEffectExecContext, params?: BehaviorParams): "yield" | void;
  effectProjectPromptMeta?(
    s: BehaviorState,
    frame: Readonly<ResolutionFrame>,
    prompt: PlayerPrompt,
    seat: SeatId,
    params?: BehaviorParams,
  ): EffectPromptMeta | void;
  /** Required for a persisted behavior stepState. Without a validator it is rejected. */
  effectValidateStepState?(
    s: BehaviorState,
    frame: Readonly<ResolutionFrame>,
    data: Record<string, unknown>,
    params?: BehaviorParams,
  ): boolean;
}

/** Runtime capabilities, kept entirely outside JSON match material. */
export type CardBehaviorSet = ReadonlyMap<string, Readonly<CardBehavior>>;

function children(value: object): unknown[] | undefined {
  const array = Array.isArray(value),
    proto = Object.getPrototypeOf(value);
  if (array ? proto !== Array.prototype : proto !== Object.prototype && proto !== null) return;
  const keys = Reflect.ownKeys(value).filter((k) => !(array && k === "length"));
  if (array && keys.length !== value.length) return;
  const result: unknown[] = [];
  for (const [index, key] of keys.entries()) {
    if (typeof key !== "string" || (array && key !== String(index))) return;
    const prop = Object.getOwnPropertyDescriptor(value, key)!;
    if (!prop.enumerable || !("value" in prop)) return;
    result.push(prop.value);
  }
  return result;
}

/** Plain finite JSON, including dense arrays; no getters, toJSON hooks, cycles or lossy fields. */
export function isSerializableJson(value: unknown, maxDepth = 64): boolean {
  if (!Number.isSafeInteger(maxDepth) || maxDepth < 0) return false;
  const path = new Set<object>();
  function visit(v: unknown, depth: number): boolean {
    if (depth > maxDepth) return false;
    if (v === null || typeof v === "string" || typeof v === "boolean") return true;
    if (typeof v === "number") return Number.isFinite(v);
    if (typeof v !== "object" || path.has(v)) return false;
    path.add(v);
    const ok = children(v)?.every((item) => visit(item, depth + 1)) ?? false;
    path.delete(v);
    return ok;
  }
  return visit(value, 0);
}
