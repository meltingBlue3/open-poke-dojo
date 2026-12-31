import styles from "./allocationPreview.module.css";
import { UiIcon } from "@open-poke-dojo/ui";

export interface AllocationSlotControl {
  count: number;
  canInc: boolean;
  canDec: boolean;
  onInc: () => void;
  onDec: () => void;
}

export interface BattleFieldAllocationOverlayProps {
  slot: number;
  isTouchInput: boolean;
  allocation: AllocationSlotControl;
  currentHp: number;
  allocDamage: number;
  previewRemainingHp: number;
  willKnockOut: boolean;
}

function MobileAllocationOverlay({
  slot,
  allocation,
  currentHp,
  previewRemainingHp,
  willKnockOut,
}: Omit<BattleFieldAllocationOverlayProps, "isTouchInput">) {
  const pillClass =
    `alloc-mobile-pill ${allocation.count > 0 ? "has" : ""} ${willKnockOut ? "ko" : ""}`.trim();

  return (
    <div className="alloc-card-overlay mobile" data-testid={`alloc-slot-${slot}`}>
      <span className={pillClass + " " + styles.preview} data-testid={`alloc-mobile-pill-${slot}`}>
        <span data-testid={`alloc-count-${slot}`}>{allocation.count} 个</span>
        {allocation.count > 0 && (
          <span>
            HP {currentHp} → {previewRemainingHp}
          </span>
        )}
        {willKnockOut && <span data-testid={`alloc-ko-badge-${slot}`}>昏厥</span>}
      </span>
      {allocation.count > 0 && (
        <button
          type="button"
          className="alloc-mobile-dec"
          aria-label="减少伤害指示物"
          data-testid={`alloc-dec-${slot}`}
          disabled={!allocation.canDec}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => {
            e.stopPropagation();
            if (allocation.canDec) allocation.onDec();
          }}
        >
          <UiIcon name="minus" size={12} strokeWidth={2.6} />
        </button>
      )}
    </div>
  );
}

function DesktopAllocationOverlay({
  slot,
  allocation,
  currentHp,
  allocDamage,
  previewRemainingHp,
  willKnockOut,
}: Omit<BattleFieldAllocationOverlayProps, "isTouchInput">) {
  return (
    <div
      className="alloc-card-overlay"
      data-testid={`alloc-slot-${slot}`}
      onClick={(e) => e.stopPropagation()}
    >
      {allocation.count > 0 && (
        <div className={willKnockOut ? "alloc-preview-badge ko" : "alloc-preview-badge"}>
          {willKnockOut ? (
            <span data-testid={`alloc-ko-badge-${slot}`}>即将昏厥</span>
          ) : (
            <span>
              {allocDamage} 伤害 · HP {currentHp} → {previewRemainingHp}
            </span>
          )}
        </div>
      )}
      <div className="alloc-stepper">
        <button
          type="button"
          aria-label="减少伤害指示物"
          data-testid={`alloc-dec-${slot}`}
          disabled={!allocation.canDec}
          onClick={allocation.onDec}
        >
          <UiIcon name="minus" size={12} />
        </button>
        <strong data-testid={`alloc-count-${slot}`}>{allocation.count}</strong>
        <button
          type="button"
          aria-label="增加伤害指示物"
          data-testid={`alloc-inc-${slot}`}
          disabled={!allocation.canInc}
          onClick={allocation.onInc}
        >
          <UiIcon name="plus" size={12} />
        </button>
      </div>
    </div>
  );
}

export function BattleFieldAllocationOverlay(props: BattleFieldAllocationOverlayProps) {
  return props.isTouchInput ? (
    <MobileAllocationOverlay {...props} />
  ) : (
    <DesktopAllocationOverlay {...props} />
  );
}
