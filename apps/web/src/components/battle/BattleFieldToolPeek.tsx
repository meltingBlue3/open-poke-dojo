import { CardFace, UiIcon, type CardPresentation } from "@open-poke-dojo/ui";

export interface BattleFieldToolPeekProps {
  owner: "self" | "opp";
  slot: number;
  toolCard: CardPresentation;
  toolCount: number;
  toolsSuppressed: boolean;
  onZoomCard?: ((card: CardPresentation) => void) | undefined;
  onInspectEntity?:
    | ((owner: "self" | "opp", slot: number, focusPrintId?: string, isToolPeek?: boolean) => void)
    | undefined;
}

export function BattleFieldToolPeek({
  owner,
  slot,
  toolCard,
  toolCount,
  toolsSuppressed,
  onZoomCard,
  onInspectEntity,
}: BattleFieldToolPeekProps) {
  return (
    <button
      type="button"
      className={`tool-peek ${toolsSuppressed ? "suppressed" : ""}`.trim()}
      data-testid={`tool-peek-${owner}-${slot}`}
      data-card-print-id={toolCard.printId}
      title={toolsSuppressed ? `${toolCard.name}（道具效果失效）` : toolCard.name}
      aria-label={`查看附着道具 · ${toolCard.name}`}
      onClick={(e) => {
        e.stopPropagation();
        if (onInspectEntity) {
          onInspectEntity(owner, slot, toolCard.printId, true);
        } else {
          onZoomCard?.(toolCard);
        }
      }}
    >
      <CardFace card={toolCard} width="100%" density="micro" dimmed={toolsSuppressed} />
      {toolsSuppressed && (
        <span className="tool-peek-lock" data-testid={`tool-peek-lock-${owner}-${slot}`}>
          <UiIcon name="lock" size={10} />
        </span>
      )}
      {toolCount > 1 && (
        <span className="tool-peek-qty" data-testid={`tool-peek-qty-${owner}-${slot}`}>
          ×{toolCount}
        </span>
      )}
    </button>
  );
}
