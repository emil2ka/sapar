"use client";

import { useId } from "react";
import { Button } from "@/components/ui/button";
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
};

export function Filters({ pack, filter, shown, onChange }: FiltersProps) {
  const t = useMessages(exploreMessages);
  const tagLabels: Record<string, string> = useMessages(tagMessages);
  const interestsId = useId();
  const accessId = useId();
  const active = filter.tags.length > 0 || filter.access.length > 0;

  return (
    <section ref={glassRef} data-glass="sheet" aria-label={t.filters} className="glass flex min-w-0 flex-col gap-4 rounded-[1.75rem] p-5 lg:col-start-1 lg:row-start-1">
      <div role="group" aria-labelledby={interestsId}>
        <p id={interestsId} className="text-sm text-mute">
          {t.interests}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {tagOptions(pack.pois).map((tag) => (
            <Chip
              key={tag}
              pressed={filter.tags.includes(tag)}
              onClick={() => onChange({ ...filter, tags: toggle(filter.tags, tag) })}
            >
              {tagLabels[tag] ?? tag}
            </Chip>
          ))}
        </div>
      </div>
      <div role="group" aria-labelledby={accessId}>
        <p id={accessId} className="text-sm text-mute">
          {t.access}
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {accessOptions(pack.pois).map((access) => (
            <Chip
              key={access}
              pressed={filter.access.includes(access)}
              onClick={() => onChange({ ...filter, access: toggle(filter.access, access) })}
            >
              {accessLabel(access, t)}
            </Chip>
          ))}
        </div>
      </div>
      <div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4">
        <p role="status" className="text-sm text-mute tabular-nums">
          {t.shown(shown, pack.pois.length)}
        </p>
        {active ? (
          <Button variant="quiet" onClick={() => onChange(NO_FILTER)}>
            {t.reset}
          </Button>
        ) : null}
      </div>
    </section>
  );
}

function Chip({ pressed, onClick, children }: { pressed: boolean; onClick: () => void; children: string }) {
  return (
    <button
      type="button"
      aria-pressed={pressed}
      onClick={onClick}
      className={cx(
        "min-h-11 rounded-control border px-3 text-sm",
        pressed ? "border-accent bg-raised font-medium text-ink" : "border-line text-mute hover:bg-surface hover:text-ink",
      )}
    >
      {pressed ? <span aria-hidden="true">✓ </span> : null}
      {children}
    </button>
  );
}
