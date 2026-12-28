import type { CardAction } from "../domain/card-action.js";
import type { CardHooks, PassiveZone, ScriptSource } from "./hooks.js";
export type * from "./hooks.js";
import type { RuleTag, AttackSlotDefinition, CardDefinition, SeatId } from "../domain/content.js";
import type { CardInstanceId } from "../domain/identity.js";
import type { EffectPromptMeta } from "../effects/handlers/types.js";
import type { RuleOps } from "./ops.js";
import type { PromptBuilder, ScriptSelection, RuleChoice } from "./prompt.js";
export type { RuleOps, EntityTarget, ZoneMove, ModifierEffect } from "./ops.js";
export type { PromptBuilder, ScriptSelection, RuleChoice } from "./prompt.js";
import type { ResolutionFrame, StepResult } from "../resolution/frame.js";
import type { Position, InPlayEntityRecord } from "../state/model.js";

export type ScriptParams = Record<string, string | number | boolean>;
type ScriptFrame = Readonly<ResolutionFrame>;
export type ScriptState = Readonly<Position>;
export type BorrowedSlot = { source: CardInstanceId; slot: string };
export type ExtraAttack = AttackSlotDefinition & { grant: null; borrowed: BorrowedSlot };

interface EffectContext {
  s: ScriptState;
  frame: ScriptFrame;
  seat: SeatId;
  readonly knockoutEnergy?: { host: InPlayEntityRecord; target: InPlayEntityRecord };
}
export interface RuleContext extends EffectContext {
  ops: RuleOps;
  answer: RuleChoice | undefined;
  result(actualCount: number, extra?: Partial<StepResult>): StepResult;
}
export interface ScriptPromptContext extends EffectContext {
  actor: SeatId;
  prompt: PromptBuilder;
}
export interface ScriptMainContext extends ScriptSource {
  ops: RuleOps;
  afterEffect(): void;
}

/** Hooks are synchronous; persist progress only via ops.flow.setStepState(), never in closures. */
export interface CardScript extends CardHooks {
  readonly id: string;
  /** Opt a native ability into suppression while its host is on the Bench. */
  readonly benchSuppression?: boolean;
  /** Lower priorities execute first; ties use the ID's standard lexical order. */
  readonly priority?: number;
  readonly declarationCheck?: string;
  didDeclareAttack?(ctx: {
    readonly params?: ScriptParams | undefined;
    s: ScriptState;
    seat: SeatId;
    user: InPlayEntityRecord;
    move: AttackSlotDefinition;
    declaredId: string;
    ops: RuleOps;
  }): "yield" | void;
  readonly tactic?: "transfer_energy" | "self_knockout" | "attach_energy" | "recover_supporter";
  readonly borrowable?: boolean;
  readonly pauses?: boolean;
  readonly restoresPrizes?: boolean;
  /** The same printed-card restriction is checked when reconstructing a public exchange. */
  readonly acceptsCard?: (definition: CardDefinition) => boolean;
  readonly validateParams?: (params?: ScriptParams) => boolean;
  rewriteCard?(
    s: ScriptState,
    seat: SeatId,
    def: CardDefinition,
    params?: ScriptParams,
  ): CardDefinition;
  extraAttacks?(s: ScriptState, entity: InPlayEntityRecord, params?: ScriptParams): ExtraAttack[];
  resolveBorrowedAttack?(
    s: ScriptState,
    attackId: string,
    copied: BorrowedSlot,
  ): { declared: AttackSlotDefinition; body: AttackSlotDefinition } | undefined;
  executeMainAction?(ctx: ScriptMainContext, action: CardAction): boolean;
  canAttackAgain?(s: ScriptState, entity: InPlayEntityRecord, params?: ScriptParams): boolean;
  canExecuteEffect?(
    s: ScriptState,
    seat: SeatId,
    source: CardInstanceId | undefined,
    params?: ScriptParams,
  ): boolean;
  effectPromptActor?(s: ScriptState, frame: ScriptFrame, params?: ScriptParams): SeatId;
  effectPrompt?(ctx: ScriptPromptContext, params?: ScriptParams): ScriptSelection | null;
  effectExecute?(ctx: RuleContext, params?: ScriptParams): "yield" | void;
  effectProjectPromptMeta?(
    s: ScriptState,
    frame: ScriptFrame,
    kind: ScriptSelection["kind"],
    seat: SeatId,
    params?: ScriptParams,
  ): EffectPromptMeta | void;
  /** Required for a persisted behavior stepState. Without a validator it is rejected. */
  effectValidateStepState?(
    s: ScriptState,
    frame: ScriptFrame,
    data: Record<string, unknown>,
    params?: ScriptParams,
  ): boolean;
}

/** Runtime capabilities, kept entirely outside JSON match material. */
export interface CardScriptSet extends ReadonlyMap<string, Readonly<CardScript>> {
  readonly tagScripts: Readonly<Partial<Record<RuleTag, string>>>;
  readonly hooks: readonly (keyof CardHooks)[];
  readonly passiveHooks: Readonly<Record<PassiveZone, readonly (keyof CardHooks)[]>>;
}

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
