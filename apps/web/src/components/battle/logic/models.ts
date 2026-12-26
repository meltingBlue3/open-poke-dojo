import type { Action } from "@open-poke-dojo/engine";
import type { BattleViewEnvelope } from "@open-poke-dojo/protocol";
import type { ProjectedEntityShape } from "../../../utils/battleHud";

export type SelectedSubject =
  | { kind: "hand"; ref: string; printId: number }
  | { kind: "field"; owner: "self" | "opp"; slot: number; printId: number }
  | { kind: "stadium"; printId: number }
  | null;

export type BoardInteractionMode =
  | { kind: "idle" }
  | { kind: "context"; slot: number }
  | { kind: "retreat"; selectedDiscard: number[] }
  | { kind: "card_action"; sourceSlot: number; scriptId: string; attachment?: number }
  | {
      kind: "candy";
      candyRef: string;
      targetSlot: number | null;
      stage2Ref: string | null;
    }
  | {
      kind: "hand_multi_action";
      cardRef: string;
      targetSlot: number;
      actions: Action[];
    };

export type ZoneInspectorState = { title: string; prints: number[]; ownDiscard?: true };

export type BattlePlayerView = BattleViewEnvelope["view"]["players"]["A"];

export function asLiveEntity(
  entity: BattlePlayerView["active"] | BattlePlayerView["bench"][number] | null | undefined,
): ProjectedEntityShape | null {
  if (!entity || "faceDown" in entity) return null;
  return entity;
}

export function getEntityAtSlot(
  player: BattlePlayerView,
  slot: number,
): ProjectedEntityShape | null {
  return slot === 0 ? asLiveEntity(player.active) : asLiveEntity(player.bench[slot - 1]);
}
