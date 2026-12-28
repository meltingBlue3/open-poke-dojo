import { UiIcon, type CardPresentation } from "@open-poke-dojo/ui";
import type { BattleLogEntry } from "../../services/matchView";
import type { BattleCatalog } from "../../utils/battleHud";

export function BattleLogSection({
  logs,
  filter,
  catalog,
  expanded,
  onToggleExpand,
  onChangeFilter,
  onZoomCard,
}: {
  logs: readonly BattleLogEntry[];
  filter: string;
  catalog?: BattleCatalog;
  expanded?: boolean;
  onToggleExpand?: () => void;
  onChangeFilter: (next: string) => void;
  onZoomCard?: (card: CardPresentation) => void;
}) {
  return (
    <>
      <div className="battle-log-filter">
        <b>日志</b>
        {["全部", "招式", "用牌"].map((item) => (
          <button
            key={item}
            type="button"
            aria-pressed={filter === item}
            onClick={() => onChangeFilter(item)}
          >
            {item}
          </button>
        ))}
        {onToggleExpand && (
          <button
            type="button"
            className="battle-log-expand-btn"
            data-testid="toggle-log-expand-btn"
            aria-label={expanded ? "收起日志高度" : "展开日志高度"}
            title={expanded ? "收起日志" : "展开日志"}
            aria-expanded={Boolean(expanded)}
            onClick={onToggleExpand}
          >
            <UiIcon name={expanded ? "chevron-down" : "chevron-up"} size={13} />
          </button>
        )}
      </div>
      {[...logs]
        .reverse()
        .filter(
          (log) =>
            filter === "全部" ||
            (filter === "招式"
              ? /宣告攻击|借用 |点伤害|伤害指示物/
              : /使用 |弃置 |展示 |放逐至|收回|交替场上|投掷硬币|互换/
            ).test(log.text),
        )
        .map((log) => (
          <p key={log.id}>
            <b>第 {log.turn} 回合</b>{" "}
            {log.segments && log.segments.length > 0
              ? log.segments.map((seg, idx) => {
                  if (seg.kind === "text") {
                    return <span key={`${log.id}-s-${idx}`}>{seg.text}</span>;
                  }
                  const card = catalog?.[seg.printId];
                  if (!card || !onZoomCard) {
                    return <span key={`${log.id}-s-${idx}`}>{seg.name}</span>;
                  }
                  return (
                    <button
                      key={`${log.id}-s-${idx}`}
                      type="button"
                      className="log-card"
                      data-testid={`log-card-chip-${seg.printId}`}
                      onClick={() => onZoomCard(card)}
                    >
                      {seg.name}
                    </button>
                  );
                })
              : log.text}
          </p>
        ))}
    </>
  );
}
