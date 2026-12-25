import { EnergyIcon, getAttributeMeta } from "@open-poke-dojo/ui";
import type { BuilderModel } from "./useDeckBuilderState";

export function BuilderCatalogFilters({ model }: { model: BuilderModel }) {
  const { search, setSearch, attribute, setAttribute, catFilter, setCatFilter } = model;
  return (
    <>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
        <div style={{ flex: "1 1 180px", position: "relative" }}>
          <input
            type="text"
            className="field-control field-control-compact field-control-muted"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="搜索此赛制可用卡牌"
            maxLength={160}
            placeholder="搜索卡名、系列或编号…"
            style={{
              width: "100%",
              padding: "8px 12px",
            }}
          />
        </div>
        <div style={{ display: "flex", gap: 4 }}>
          {(
            [
              { id: "all", label: "全部" },
              { id: "pokemon", label: "宝可梦" },
              { id: "trainer", label: "训练家" },
              { id: "energy", label: "能量" },
            ] as const
          ).map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setCatFilter(c.id);
                setAttribute(null);
              }}
              style={{
                border: "none",
                borderRadius: 9,
                padding: "6px 10px",
                backgroundColor: catFilter === c.id ? "var(--navy)" : "var(--surface2)",
                color: catFilter === c.id ? "#ffffff" : "var(--ink2)",
                fontSize: 12,
                fontWeight: 700,
                cursor: "pointer",
              }}
            >
              {c.label}
            </button>
          ))}
        </div>
      </div>

      {catFilter !== "trainer" && (
        <div className="search-tools">
          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((code) => (
            <button
              key={code}
              aria-label={getAttributeMeta(code).label}
              aria-pressed={attribute === code}
              onClick={() => setAttribute(attribute === code ? null : code)}
            >
              <EnergyIcon code={code} size={20} />
            </button>
          ))}
        </div>
      )}
    </>
  );
}
