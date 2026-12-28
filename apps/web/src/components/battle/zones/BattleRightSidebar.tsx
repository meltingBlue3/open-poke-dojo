import { useState, type ReactNode } from "react";
import { UiIcon, type CardPresentation } from "@open-poke-dojo/ui";
import type { BattleLogEntry } from "../../../services/matchView";
import type { BattleCatalog } from "../../../utils/battleHud";
import { BattleLogSection } from "../BattleInspectorPanel";

export function BattleRightSidebar({
  sidebarWidth,
  isSpectator,
  controls,
  soloBar,
  playersEl,
  quotaStrip,
  inspectorEl,
  logs,
  logFilter,
  catalog,
  onChangeLogFilter,
  onRequestConcede,
  onCollapseSidebar,
  onZoomCard,
}: {
  sidebarWidth: number;
  isSpectator: boolean;
  controls: ReactNode;
  soloBar: ReactNode;
  playersEl: ReactNode;
  quotaStrip: ReactNode;
  inspectorEl: ReactNode;
  logs: readonly BattleLogEntry[];
  logFilter: string;
  catalog: BattleCatalog;
  onChangeLogFilter: (next: string) => void;
  onRequestConcede: () => void;
  onCollapseSidebar?: (() => void) | undefined;
  onZoomCard: (card: CardPresentation) => void;
}) {
  const [logExpanded, setLogExpanded] = useState(false);
  return (
    <aside
      data-testid="battle-right-sidebar"
      className="battle-right-sidebar"
      style={{ width: sidebarWidth }}
    >
      <div className="battle-tools">
        {controls}
        {!isSpectator && (
          <button
            type="button"
            className="battle-tool-icon-btn concede"
            data-testid="concede-btn"
            title="投降"
            aria-label="投降"
            onClick={onRequestConcede}
          >
            <UiIcon name="flag" size={15} />
          </button>
        )}
        {onCollapseSidebar && (
          <button
            type="button"
            className="battle-tool-icon-btn"
            data-testid="collapse-sidebar-btn"
            title="收起侧边栏（纯净战斗场）"
            aria-label="收起侧边栏"
            onClick={onCollapseSidebar}
          >
            <UiIcon name="panel-right-close" size={15} />
          </button>
        )}
      </div>
      {soloBar}
      {playersEl}
      {quotaStrip}
      <section className="table-inspect">{inspectorEl}</section>
      <section className={`table-log ${logExpanded ? "expanded" : ""}`.trim()}>
        <BattleLogSection
          logs={logs}
          filter={logFilter}
          catalog={catalog}
          expanded={logExpanded}
          onToggleExpand={() => setLogExpanded((prev) => !prev)}
          onChangeFilter={onChangeLogFilter}
          onZoomCard={onZoomCard}
        />
      </section>
    </aside>
  );
}
