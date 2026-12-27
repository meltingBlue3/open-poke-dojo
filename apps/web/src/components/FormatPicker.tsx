import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { FormatInfo } from "@open-poke-dojo/cards";
import type { PublicCatalog } from "@open-poke-dojo/protocol/client";
import { AnchoredPopover, UiIcon } from "@open-poke-dojo/ui";
import { catalog } from "../services/catalog";
import "./format-picker.css";

function groups(manifest: PublicCatalog, search: string) {
  const rows = new Map<string, { name: string; order: number; entries: FormatInfo[] }>();
  const query = search.trim().toLowerCase().split(/\s+/u);
  for (const id of manifest.formats) {
    const meta = manifest.formatMeta[id];
    if (!meta || meta.audience === "internal") continue;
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
    const marks = meta.legalMarks?.join("/");
    const terms = [
      name,
      id,
      meta.name,
      meta.shortName,
      meta.eraId,
      meta.startsOn,
      marks,
      meta.legalMarks?.join(""),
    ]
      .filter(Boolean)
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
  for (const group of rows.values()) {
    if (group.order > 0) {
      group.entries.sort((a, b) => (b.startsOn ?? "").localeCompare(a.startsOn ?? ""));
    }
  }
  return [...rows.values()].sort((a, b) => a.order - b.order);
}

function formatSubtitle(meta: FormatInfo) {
  return [meta.eraId, meta.startsOn, meta.legalMarks?.join("/")].filter(Boolean).join(" · ");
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
  const id = useId();
  const shown = open && !disabled;

  useEffect(() => {
    if (shown) input.current?.focus({ preventScroll: true });
  }, [shown]);

  const close = useCallback(() => {
    setOpen(false);
    setSearch("");
  }, []);

  const finish = useCallback(() => {
    close();
    trigger.current?.focus({ preventScroll: true });
  }, [close]);

  const handleListKeyDown = (e: KeyboardEvent<HTMLElement>) => {
    if (!shown) return;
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
  };

  const visible = shown ? groups(catalog, search) : [];
  return (
    <div className="fmt-picker" onKeyDown={handleListKeyDown}>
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
      <AnchoredPopover
        open={shown}
        anchorRef={trigger}
        onClose={close}
        id={id}
        ariaLabel="选择赛制"
        data-testid={prefix + "-panel"}
        className="fmt-panel"
        offset={4}
        matchAnchorWidth
        zIndex="var(--z-dropdown)"
      >
        <label className="fmt-search">
          <UiIcon name="search" size={15} />
          <input
            ref={input}
            type="search"
            aria-label="搜索赛制"
            placeholder="名称、环境编号、赛标或日期"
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
                    {formatSubtitle(meta) && <small>{formatSubtitle(meta)}</small>}
                  </span>
                  {value === meta.id && <UiIcon name="check" size={15} />}
                </button>
              ))}
            </div>
          ))}
          {!visible.length && <p role="status">没有匹配的赛制</p>}
        </div>
      </AnchoredPopover>
    </div>
  );
}
