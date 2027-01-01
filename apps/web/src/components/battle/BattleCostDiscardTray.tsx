import type { Action } from "@open-poke-dojo/engine";
import { bindHorizontalWheel, Button, CardFace } from "@open-poke-dojo/ui";
import type { BattleCatalog } from "../../utils/battleHud";
import type { BattlePlayerView } from "./logic/models";
import styles from "./BattleCostDiscardTray.module.css";

export interface BattleCostDiscardTrayProps {
  isMobile: boolean;
  catalog: BattleCatalog;
  hand: BattlePlayerView["hand"];
  costTrayCardRef: string;
  costTrayDiscards: string[];
  requiredCostDiscards: number;
  matchingCostAction: Action | undefined;
  onToggleCostDiscard: (ref: string) => void;
  onCancel: () => void;
  onConfirm: (action: Action) => void;
}

export function BattleCostDiscardTray({
  isMobile,
  catalog,
  hand,
  costTrayCardRef,
  costTrayDiscards,
  requiredCostDiscards,
  matchingCostAction,
  onToggleCostDiscard,
  onCancel,
  onConfirm,
}: BattleCostDiscardTrayProps) {
  return (
    <div data-testid="ultra-ball-discard-tray" className="cost-discard-tray">
      <div className={`prompt-hand-tray-hd ${isMobile ? "mobile" : ""}`.trim()}>
        <div className="prompt-hand-tray-title">
          <div className="prompt-hand-tray-heading">
            <span className="prompt-hand-tray-name">
              选择 {requiredCostDiscards} 张手牌作为代价
            </span>
            <span
              className={`prompt-hand-tray-count ${matchingCostAction ? "is-ready" : ""}`.trim()}
            >
              已选 {costTrayDiscards.length} / {requiredCostDiscards}
            </span>
          </div>
        </div>
        <div className="prompt-hd-actions">
          <Button intent="ghost" size="sm" className={styles.cancelBtn} onClick={onCancel}>
            取消
          </Button>
          <Button
            intent="primary"
            size="sm"
            className={styles.confirmBtn}
            disabled={!matchingCostAction}
            onClick={() => matchingCostAction && onConfirm(matchingCostAction)}
          >
            确认并发动
          </Button>
        </div>
      </div>
      <div className="prompt-hand-tray-scroll-wrap">
        <div
          ref={bindHorizontalWheel}
          className={`prompt-hand-tray-scroll ${isMobile ? "mobile" : ""}`.trim()}
        >
          <div className={`prompt-hand-tray-list ${isMobile ? "mobile" : ""}`.trim()}>
            {(hand ?? [])
              .filter((c) => c.ref !== costTrayCardRef)
              .map((item) => {
                const card = catalog[item.print];
                if (!card) return null;
                const picked = costTrayDiscards.includes(item.ref);
                return (
                  <div
                    key={item.ref}
                    className={`prompt-hand-tray-item ${isMobile ? "mobile" : ""} ${picked ? "is-picked" : ""}`.trim()}
                  >
                    <CardFace
                      card={card}
                      width="100%"
                      density="compact"
                      selected={picked}
                      onClick={() => onToggleCostDiscard(item.ref)}
                    />
                    {picked && <span className="prompt-picked-badge coral">已选</span>}
                  </div>
                );
              })}
          </div>
        </div>
      </div>
    </div>
  );
}
