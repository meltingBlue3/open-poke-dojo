import { EnergyIcon } from "./EnergyIcon.js";
import type { CardEnergyGroup } from "./cardFaceTypes.js";

export interface VisibleEnergySlot {
  grouped: boolean;
  codes: (number | number[])[];
  label?: string | undefined;
}

export interface VisibleEnergyResult {
  slots: VisibleEnergySlot[];
  overflow: number;
}

export function buildVisibleEnergySlots(
  energyCodes: (number | number[])[],
  energyGroups: readonly CardEnergyGroup[] | undefined,
  maxVisible: number,
): VisibleEnergyResult {
  if (!energyGroups || energyGroups.length === 0) {
    const shown = energyCodes.slice(0, maxVisible);
    return {
      slots: shown.map((code) => ({ grouped: false, codes: [code] })),
      overflow: Math.max(0, energyCodes.length - shown.length),
    };
  }

  const slots: VisibleEnergySlot[] = [];
  let shown = 0;

  for (const group of energyGroups) {
    if (group.codes.length === 0) continue;
    const remaining = maxVisible - shown;
    if (remaining <= 0) break;

    if (group.codes.length <= remaining) {
      slots.push({
        grouped: group.codes.length > 1,
        codes: group.codes,
        label: group.label,
      });
      shown += group.codes.length;
    } else if (shown === 0) {
      slots.push({
        grouped: group.codes.length > 1,
        codes: group.codes.slice(0, remaining),
        label: group.label,
      });
      shown += remaining;
      break;
    } else {
      break;
    }
  }

  return { slots, overflow: Math.max(0, energyCodes.length - shown) };
}

export interface CardEnergyRowProps {
  slots: VisibleEnergySlot[];
  iconSize: number;
  keyPrefix: string;
}

export function CardEnergyRow({ slots, iconSize, keyPrefix }: CardEnergyRowProps) {
  return (
    <>
      {slots.map((slot, sIdx) =>
        slot.grouped ? (
          <span
            key={`${keyPrefix}-g-${sIdx}`}
            className="opd-energy-group"
            data-testid="energy-card-group"
            title={slot.label}
          >
            {slot.codes.map((code, cIdx) => (
              <EnergyIcon key={`${keyPrefix}-g-${sIdx}-${cIdx}`} code={code} size={iconSize} />
            ))}
          </span>
        ) : (
          <EnergyIcon key={`${keyPrefix}-${sIdx}`} code={slot.codes[0]!} size={iconSize} />
        ),
      )}
    </>
  );
}
