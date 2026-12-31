import type { CardPresentation } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../../utils/battleHud";
import { BattleFieldCard, type DamageFloatBadge } from "../BattleFieldCard";
import { asLiveEntity, type BattlePlayerView } from "../battleTypes";

export function BattleBenchRow({
  owner,
  bench,
  catalog,
  benchSize,
  isMobile,
  isTouchInput = isMobile,
  toolsSuppressed,
  getSlotProps,
  damageFloats,
  onClickSlot,
  onZoomCard,
  onInspectEntity,
  onHoverSlot,
}: {
  owner: "self" | "opp";
  bench: BattlePlayerView["bench"];
  catalog: BattleCatalog;
  benchSize: (count: number) => number;
  isMobile: boolean;
  isTouchInput?: boolean;
  toolsSuppressed: boolean;
  getSlotProps: (slot: number) => Record<string, unknown>;
  damageFloats: Record<string, DamageFloatBadge>;
  onClickSlot: (slot: number, printId: string) => void;
  onZoomCard: (card: CardPresentation) => void;
  onInspectEntity?:
    | ((owner: "self" | "opp", slot: number, focusPrintId?: string, isToolPeek?: boolean) => void)
    | undefined;
  onHoverSlot?: ((slot: number, hovering: boolean) => void) | undefined;
}) {
  return (
    <div className="table-bench" data-dense-bench={bench.length > 5 ? "true" : "false"}>
      {bench.map((mon, idx) => {
        const live = asLiveEntity(mon);
        const entry = live ? catalog[live.print] : undefined;
        if (!live || !entry) return null;
        const slot = idx + 1;
        return (
          <BattleFieldCard
            key={`${owner === "opp" ? "ob" : "sb"}-${idx}`}
            owner={owner}
            slot={slot}
            entity={live}
            card={entry}
            catalog={catalog}
            width={benchSize(bench.length)}
            isMobile={isMobile}
            isTouchInput={isTouchInput}
            toolsSuppressed={toolsSuppressed}
            {...getSlotProps(slot)}
            damageFloat={damageFloats[`${owner}:${slot}`] ?? null}
            onClick={() => onClickSlot(slot, live.print)}
            onZoomCard={onZoomCard}
            onInspectEntity={onInspectEntity}
            onHoverChange={onHoverSlot ? (hovering) => onHoverSlot(slot, hovering) : undefined}
          />
        );
      })}
      {Array.from({ length: Math.max(0, 5 - bench.length) }, (_, i) => (
        <i key={i} data-fx-bench-empty={bench.length + i + 1} style={{ width: benchSize(5) }} />
      ))}
    </div>
  );
}
