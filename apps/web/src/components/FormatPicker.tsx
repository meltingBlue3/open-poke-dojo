import { useEffect, useId, useRef, useState } from "react";
import type { FormatInfo } from "@open-poke-dojo/cards";
import type { PublicCatalog } from "@open-poke-dojo/protocol/client";
import { UiIcon } from "@open-poke-dojo/ui";
import { catalog } from "../services/catalog";
import "./format-picker.css";

function groups(manifest: PublicCatalog, search: string) {
  const rows = new Map<string, { name: string; order: number; entries: FormatInfo[] }>();
  const query = search.trim().toLowerCase().split(/\s+/u);
  for (const id of manifest.formats) {
    const meta = manifest.formatMeta[id]!;
    const year = meta.startsOn?.slice(0, 4);
    const historic = !!meta.eraId || id.startsWith("era-");
    const name =
      id === "standard"
        ? "标准"
        : id === "expanded"
          ? "开放"
          : historic
            ? "历史 · " + (year ? year + " 年" : "日期未标注")
            : "其他赛制";
    const terms = [name, id, meta.name, meta.shortName, meta.eraId, meta.startsOn]
      .join(" ")
      .toLowerCase();
    if (!query.every((word) => terms.includes(word))) continue;
    const order =
      id === "standard"
        ? -2
        : id === "expanded"
          ? -1
          : historic
            ? 10000 - Number(year ?? 0)
            : 10001;
    const group = rows.get(name) ?? { name, order, entries: [] };
    group.entries.push(meta);
    rows.set(name, group);
  }
  return [...rows.values()].sort((a, b) => a.order - b.order);
}

// Expanding or searching lists manifest metadata only. Selecting commits the
// caller's state (a draft in the gallery, the actual format in the lobby).
export function FormatPicker({
  value,
  onChange,
  disabled = false,
  prefix,
}: {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  prefix: "format-toggle" | "filter-format";
}) {
  const [open, setOpen] = useState(false),
    [search, setSearch] = useState("");
  const trigger = useRef<HTMLButtonElement>(null),
    input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const picker = useRef<HTMLDivElement>(null);
  const id = useId();
  const shown = open && !disabled;
  useEffect(() => {
    if (shown) input.current?.focus();
  }, [shown]);
  const close = () => {
    setOpen(false);
    setSearch("");
  };
  useEffect(() => {
    if (!shown) return;
    // Close after an outside click has activated its target. Closing on blur
    // collapses the list between pointerdown and pointerup and can swallow a tap.
    const outside = (event: MouseEvent) => {
      if (!picker.current?.contains(event.target as Node | null)) close();
    };
    document.addEventListener("click", outside);
    return () => document.removeEventListener("click", outside);
  }, [shown]);
  const finish = () => {
    close();
    trigger.current?.focus();
  };
  const visible = shown ? groups(catalog, search) : [];
  return (
    <div
      className="fmt-picker"
      ref={picker}
      onKeyDown={(e) => {
        if (!shown) return;
        if (e.key === "Tab") {
          requestAnimationFrame(() => {
            if (picker.current && !picker.current.contains(document.activeElement)) close();
          });
          return;
        }
        if (e.key === "Escape") {
          e.stopPropagation();
          e.preventDefault();
          finish();
          return;
        }
        if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
        if (e.target === input.current && (e.key === "Home" || e.key === "End")) return;
        const buttons = Array.from(list.current?.querySelectorAll("button") ?? []);
        if (!buttons.length) return;
        const i = buttons.indexOf(e.target as HTMLButtonElement);
        e.preventDefault();
        const next =
          e.key === "Home"
            ? 0
            : e.key === "End"
              ? buttons.length - 1
              : e.key === "ArrowDown"
                ? Math.min(i + 1, buttons.length - 1)
                : i < 0
                  ? buttons.length - 1
                  : Math.max(0, i - 1);
        buttons[next]?.focus();
      }}
    >
      <button
        type="button"
        ref={trigger}
        data-testid={prefix + "-picker"}
        className="fmt-trigger"
        disabled={disabled}
        aria-expanded={shown}
        aria-controls={shown ? id : undefined}
        onClick={() => (shown ? close() : setOpen(true))}
      >
        <span className="fmt-caption">赛制</span>
        <strong>{catalog.formatMeta[value]?.name ?? value}</strong>
        <UiIcon name="chevron-right" size={14} />
      </button>
      {shown && (
        <section id={id} aria-label="选择赛制" className="fmt-panel">
          <label className="fmt-search">
            <UiIcon name="search" size={15} />
            <input
              ref={input}
              type="search"
              aria-label="搜索赛制"
              placeholder="名称、环境编号或日期"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <div className="fmt-options" ref={list}>
            {visible.map((group) => (
              <div role="group" aria-label={group.name} key={group.name}>
                <div className="fmt-heading" aria-hidden="true">
                  {group.name}
                </div>
                {group.entries.map((meta) => (
                  <button
                    type="button"
                    key={meta.id}
                    data-testid={prefix + "-" + meta.id}
                    aria-pressed={value === meta.id}
                    onClick={() => {
                      onChange(meta.id);
                      finish();
                    }}
                  >
                    <span>
                      <b>{meta.name}</b>
                      {(meta.eraId || meta.startsOn) && (
                        <small>{[meta.eraId, meta.startsOn].filter(Boolean).join(" · ")}</small>
                      )}
                    </span>
                    {value === meta.id && <UiIcon name="check" size={15} />}
                  </button>
                ))}
              </div>
            ))}
            {!visible.length && <p role="status">没有匹配的赛制</p>}
          </div>
        </section>
      )}
    </div>
  );
}
