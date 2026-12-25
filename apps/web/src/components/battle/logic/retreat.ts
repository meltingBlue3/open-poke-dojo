import type { Action } from "@open-poke-dojo/engine";
import type { ProjectedEntityShape } from "../../../utils/battleHud";

export interface RetreatEnergyOption {
  attIdx: number;
  printId: number;
  units: number;
  selected: boolean;
  canToggle: boolean;
}

export interface RetreatAnalysis {
  requiredCost: number;
  isFree: boolean;
  energyOptions: RetreatEnergyOption[];
  selectedUnits: number;
  matchedDiscard: number[] | null;
  legalBenchSlots: Set<number>;
  singleDiscardPreset: number[] | null;
  findActionForBenchSlot: (fieldSlot: number) => Extract<Action, { kind: "retreat" }> | null;
}

function canonicalDiscardKey(indices: readonly number[]): string {
  return [...indices].sort((a, b) => a - b).join(",");
}

export function analyzeRetreatState(
  retreatActions: readonly Extract<Action, { kind: "retreat" }>[],
  activeEntity: ProjectedEntityShape | null,
  selectedDiscard: readonly number[],
): RetreatAnalysis {
  const uniqueDiscardMap = new Map<string, number[]>();
  for (const act of retreatActions) {
    const sorted = [...act.discard].sort((a, b) => a - b);
    uniqueDiscardMap.set(canonicalDiscardKey(sorted), sorted);
  }
  const uniqueDiscardSets = Array.from(uniqueDiscardMap.values());
  const isFree = uniqueDiscardMap.has("");

  const energyUnitFor = (attIdx: number): number => {
    const projected = activeEntity?.attachmentEnergyUnits?.[attIdx];
    if (projected !== undefined) return projected;
    const role = activeEntity?.roles[attIdx];
    return role === "basic_energy" || role === "special_energy" ? 1 : 0;
  };

  const requiredCost =
    activeEntity?.retreatCost !== undefined
      ? activeEntity.retreatCost
      : isFree
        ? 0
        : uniqueDiscardSets[0]
          ? uniqueDiscardSets[0].reduce((sum, idx) => sum + energyUnitFor(idx), 0)
          : 0;

  const selectedSet = new Set(selectedDiscard);
  const selectedKey = canonicalDiscardKey(selectedDiscard);
  const matchedDiscard = isFree ? [] : (uniqueDiscardMap.get(selectedKey) ?? null);

  const selectedUnits = selectedDiscard.reduce((sum, idx) => sum + energyUnitFor(idx), 0);

  const energyOptions: RetreatEnergyOption[] = [];
  if (activeEntity) {
    activeEntity.attachments.forEach((printId, attIdx) => {
      const units = energyUnitFor(attIdx);
      if (units <= 0) return;
      const isSelected = selectedSet.has(attIdx);
      const canExtend =
        isSelected ||
        uniqueDiscardSets.some(
          (set) => set.includes(attIdx) && selectedDiscard.every((s) => set.includes(s)),
        );
      energyOptions.push({
        attIdx,
        printId,
        units,
        selected: isSelected,
        canToggle: canExtend,
      });
    });
  }

  const legalBenchSlots = new Set<number>();
  if (matchedDiscard !== null) {
    const key = canonicalDiscardKey(matchedDiscard);
    for (const act of retreatActions) {
      if (canonicalDiscardKey(act.discard) === key) {
        legalBenchSlots.add(act.bench + 1);
      }
    }
  }

  const singleDiscardPreset =
    !isFree && uniqueDiscardSets.length === 1 && uniqueDiscardSets[0]!.length > 0
      ? uniqueDiscardSets[0]!
      : null;

  const findActionForBenchSlot = (fieldSlot: number) => {
    if (matchedDiscard === null || fieldSlot < 1) return null;
    const key = canonicalDiscardKey(matchedDiscard);
    return (
      retreatActions.find(
        (a) => a.bench === fieldSlot - 1 && canonicalDiscardKey(a.discard) === key,
      ) ?? null
    );
  };

  return {
    requiredCost,
    isFree,
    energyOptions,
    selectedUnits,
    matchedDiscard,
    legalBenchSlots,
    singleDiscardPreset,
    findActionForBenchSlot,
  };
}
