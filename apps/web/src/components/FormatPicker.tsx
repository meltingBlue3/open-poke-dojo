import { useCallback, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import type { FormatInfo } from "@open-poke-dojo/cards";
import type { PublicCatalog } from "@open-poke-dojo/protocol/client";
import { AnchoredPopover, UiIcon } from "@open-poke-dojo/ui";
import { catalog } from "../services/catalog";
import { formatLabel } from "../utils/deckHelpers";
import "./format-picker.css";
import styles from "./FormatPicker.module.css";

function classifyFormat(id: string, meta: FormatInfo) {
  const year = meta.startsOn?.slice(0, 4);
  const historic = !!meta.eraId || id.startsWith("era-");
  if (id === "standard") return { name: "标准", order: -2 };
  if (id === "expanded") return { name: "开放", order: -1 };
  if (historic) {
    return {
      name: "历史 · " + (year ? year + " 年" : "日期未标注"),
      order: 10000 - Number(year ?? 0),
    };
  }
  return { name: "其他赛制", order: 10001 };
}

function matchesSearch(name: string, id: string, meta: FormatInfo, query: readonly string[]) {
  if (!query.length) return true;
  const terms = [
    name,
    id,
    meta.name,
    meta.shortName,
    meta.eraId,
    meta.startsOn,
    meta.legalMarks?.join("/"),
    meta.legalMarks?.join(""),
  ]
    .filter(Boolean)
    .join(" ")
    .toLowerCase();
  return query.every((word) => terms.includes(word));
}

function groups(manifest: PublicCatalog, search: string) {
  const rows = new Map<string, { name: string; order: number; entries: FormatInfo[] }>();
  const query = search.trim().toLowerCase().split(/\s+/u).filter(Boolean);
  for (const id of manifest.formats) {
    const meta = manifest.formatMeta[id];
    if (!meta || meta.audience === "internal") continue;
    const { name, order } = classifyFormat(id, meta);
    if (!matchesSearch(name, id, meta, query)) continue;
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

function moveListFocus(
  e: KeyboardEvent<HTMLElement>,
  inputEl: HTMLInputElement | null,
  listEl: HTMLDivElement | null,
) {
  if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(e.key)) return;
  if (e.target === inputEl && (e.key === "Home" || e.key === "End")) return;
  const buttons = Array.from(listEl?.querySelectorAll("button") ?? []);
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
}

function resolveTriggerLabel(value: string, allowAll: boolean, allLabel: string) {
  if (!value && allowAll) return allLabel;
  if (value && !catalog.formats.includes(value)) return `${formatLabel(value)}（已不可用）`;
  return catalog.formatMeta[value]?.name ?? formatLabel(value);
}

function FormatOptionList({
  prefix,
  value,
  search,
  allowAll,
  allLabel,
  onSelect,
}: {
  prefix: FormatPickerPrefix;
  value: string;
  search: string;
  allowAll: boolean;
  allLabel: string;
  onSelect: (next: string) => void;
}) {
  const visible = groups(catalog, search);
  const showAll =
    allowAll && (!search.trim() || allLabel.toLowerCase().includes(search.trim().toLowerCase()));
  return (
    <>
      {showAll && (
        <button
          type="button"
          data-testid={prefix + "-all"}
          aria-pressed={value === ""}
          onClick={() => onSelect("")}
        >
          <span>
            <b>{allLabel}</b>
          </span>
          {value === "" && <UiIcon name="check" size={15} />}
        </button>
      )}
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
              onClick={() => onSelect(meta.id)}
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
      {!visible.length && !showAll && <p role="status">没有匹配的赛制</p>}
    </>
  );
}

export type FormatPickerPrefix =
  "format-toggle" | "filter-format" | "builder-format" | "import-format" | "decks-format";

export interface FormatPickerProps {
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean | undefined;
  prefix: FormatPickerPrefix;
  allowAll?: boolean | undefined;
  allLabel?: string | undefined;
  compact?: boolean | undefined;
  showCaption?: boolean | undefined;
  align?: "start" | "end" | undefined;
  zIndex?: string | undefined;
  ariaLabel?: string | undefined;
}

// Expanding or searching lists manifest metadata only. Selecting commits the
// caller's state (a draft in the gallery, the actual format in the lobby).
export function FormatPicker({
  value,
  onChange,
  disabled = false,
  prefix,
  allowAll = false,
  allLabel = "全部赛制",
  compact = false,
  showCaption = true,
  align,
  zIndex = "var(--z-dropdown)",
  ariaLabel = "选择赛制",
}: FormatPickerProps) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  const input = useRef<HTMLInputElement>(null);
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

  const selectOption = useCallback(
    (next: string) => {
      onChange(next);
      close();
      trigger.current?.focus({ preventScroll: true });
    },
    [onChange, close],
  );

  return (
    <div
      className={compact ? "fmt-picker fmt-picker-compact" : "fmt-picker"}
      onKeyDown={(e) => {
        if (shown) moveListFocus(e, input.current, list.current);
      }}
    >
      <button
        type="button"
        ref={trigger}
        data-testid={prefix + "-picker"}
        className="fmt-trigger"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-expanded={shown}
        aria-controls={shown ? id : undefined}
        onClick={() => (shown ? close() : setOpen(true))}
      >
        {showCaption && <span className="fmt-caption">赛制</span>}
        <strong>{resolveTriggerLabel(value, allowAll, allLabel)}</strong>
        <UiIcon name="chevron-right" size={14} />
      </button>
      <AnchoredPopover
        open={shown}
        anchorRef={trigger}
        onClose={close}
        id={id}
        ariaLabel={ariaLabel}
        data-testid={prefix + "-panel"}
        className="fmt-panel"
        align={align ?? (compact ? "end" : "start")}
        offset={4}
        matchAnchorWidth
        minWidth={320}
        zIndex={zIndex}
      >
        <label className={styles.search}>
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
          {shown && (
            <FormatOptionList
              prefix={prefix}
              value={value}
              search={search}
              allowAll={allowAll}
              allLabel={allLabel}
              onSelect={selectOption}
            />
          )}
        </div>
      </AnchoredPopover>
    </div>
  );
}
