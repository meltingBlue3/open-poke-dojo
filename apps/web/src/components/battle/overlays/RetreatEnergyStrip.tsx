import { bindHorizontalWheel, CardFace } from "@open-poke-dojo/ui";
import type { BattleBoardOverlaysProps } from "./overlayTypes";
export function renderRetreatEnergyStrip({
  mode,
  retreatAnalysis,
  catalog,
  isMobile,
  onToggleRetreatDiscard,
}: Pick<
  BattleBoardOverlaysProps,
  "mode" | "retreatAnalysis" | "catalog" | "isMobile" | "onToggleRetreatDiscard"
>) {
  if (mode.kind !== "retreat" || retreatAnalysis.isFree) return null;
  const ready = retreatAnalysis.matchedDiscard !== null;
  return (
    <div
      className="retreat-energy-strip"
      data-testid="retreat-energy-strip"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="retreat-energy-hd">
        <span>
          撤退弃能：
          <strong className={ready ? "ready" : ""}>
            {retreatAnalysis.selectedUnits} / {retreatAnalysis.requiredCost}
          </strong>{" "}
          单位
        </span>
        {ready && <span className="retreat-step2-hint">点击高亮备战卡换位</span>}
      </div>
      <div ref={bindHorizontalWheel} className="retreat-energy-cards">
        {retreatAnalysis.energyOptions.map((opt) => {
          const card = catalog[opt.printId];
          if (!card) return null;
          return (
            <button
              key={`retreat-att-${opt.attIdx}`}
              type="button"
              className={`retreat-energy-item ${opt.selected ? "selected" : ""}`}
              data-testid={`retreat-energy-opt-${opt.attIdx}`}
              disabled={!opt.canToggle}
              onClick={() => onToggleRetreatDiscard(opt.attIdx)}
            >
              <div className="retreat-energy-thumb">
                <CardFace
                  card={card}
                  width={isMobile ? 48 : 58}
                  density="micro"
                  selected={opt.selected}
                  dimmed={!opt.canToggle}
                />
                <span
                  className="retreat-unit-badge"
                  title={`${card.name}（1 张 · 可抵 ${opt.units} 撤退费用）`}
                >
                  {opt.units}能
                </span>
                {opt.selected && <span className="retreat-pick-badge">弃置</span>}
              </div>
              <span className="retreat-energy-name">{card.name}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
