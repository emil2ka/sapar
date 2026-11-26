"use client";

import { useEffect, useId, useRef, useState } from "react";
import { glassRef } from "@/components/glass/glass-registry";
import { cx } from "@/components/ui/cx";
import type { RegionPack } from "@/domain/types";
import { exploreMessages, tagMessages } from "@/i18n/map";
import { useMessages } from "@/i18n/use-locale";
import { accessOptions, NO_FILTER, tagOptions, toggle, type CatalogueFilter } from "./catalogue";
import { accessLabel } from "./labels";

type FiltersProps = {
  pack: RegionPack;
  filter: CatalogueFilter;
  shown: number;
  onChange: (filter: CatalogueFilter) => void;
  /** Says that prices and times are demo estimates; shown on top of the filters. */
  note: string | null;
};

/** The filters fold into two drop-down lists in one row, so the places start right under them. */
export function Filters({ pack, filter, shown, onChange, note }: FiltersProps) {
  const t = useMessages(exploreMessages);
  const tagLabels: Record<string, string> = useMessages(tagMessages);
  const active = filter.tags.length > 0 || filter.access.length > 0;
  const tags = tagOptions(pack.pois).map((tag) => ({ value: tag, label: tagLabels[tag] ?? tag }));
  const access = accessOptions(pack.pois).map((value) => ({ value, label: accessLabel(value, t) }));

  return (
    <section ref={glassRef} data-glass="pane" aria-label={t.filters} className="glass flex min-w-0 flex-col gap-3 rounded-[1.75rem] p-4 lg:col-start-1 lg:row-start-1">
      <div className="grid grid-cols-2 gap-2">
        <Dropdown
          label={t.interests}
          options={tags}
          chosen={filter.tags}
          onToggle={(tag) => onChange({ ...filter, tags: toggle(filter.tags, tag) })}
        />
        <Dropdown
          label={t.access}
          options={access}
          chosen={filter.access}
          onToggle={(value) => onChange({ ...filter, access: toggle(filter.access, value as (typeof filter.access)[number]) })}
        />
      </div>
      <div className="flex min-h-9 flex-wrap items-center justify-between gap-x-4 px-1">
        <p role="status" className="text-sm text-mute tabular-nums">
          {t.shown(shown, pack.pois.length)}
        </p>
        {active ? (
          <button type="button" onClick={() => onChange(NO_FILTER)} className="min-h-9 text-sm font-medium text-accent underline-offset-4 hover:underline">
            {t.reset}
          </button>
        ) : null}
      </div>
      {note ? <p className="px-1 text-xs text-mute">{note}</p> : null}
    </section>
  );
}

type Option = { value: string; label: string };

/** A button with the current choice; it opens a list of checkboxes under it. Escape or a tap outside closes it. */
function Dropdown({ label, options, chosen, onToggle }: { label: string; options: Option[]; chosen: readonly string[]; onToggle: (value: string) => void }) {
  const t = useMessages(exploreMessages);
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const listId = useId();

  useEffect(() => {
    if (!open) return undefined;
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const names = options.filter((option) => chosen.includes(option.value)).map((option) => option.label);
  const summary = names.length === 0 ? t.anyChoice : names.length === 1 ? names[0] : t.pickedChoice(names.length);
  return (
    <div ref={root} className="relative min-w-0">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={listId}
        onClick={() => setOpen(!open)}
        className={cx(
          "flex min-h-14 w-full items-center justify-between gap-2 rounded-2xl border px-3.5 text-left",
          names.length > 0 ? "border-accent bg-field" : "border-ink/20 bg-field",
        )}
      >
        <span className="min-w-0">
          <span className="block text-xs text-mute">{label}</span>
          <span className="block truncate text-[0.9375rem] font-medium">{summary}</span>
        </span>
        <svg aria-hidden="true" viewBox="0 0 24 24" className={cx("size-5 shrink-0 text-mute transition-transform", open ? "rotate-180" : null)} fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open ? (
        <ul
          id={listId}
          aria-label={label}
          className="absolute top-[calc(100%+0.375rem)] left-0 z-40 max-h-[min(22rem,60dvh)] w-[max(100%,15rem)] overflow-y-auto rounded-2xl border border-ink/15 bg-surface/95 p-1.5 shadow-[0_18px_40px_rgb(0_4_16/0.45)] backdrop-blur-xl"
        >
          {options.map((option) => {
            const on = chosen.includes(option.value);
            return (
              <li key={option.value}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 rounded-xl px-3 hover:bg-ink/8">
                  <input type="checkbox" checked={on} onChange={() => onToggle(option.value)} className="size-5 shrink-0" />
                  <span className={on ? "font-medium" : undefined}>{option.label}</span>
                </label>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}
