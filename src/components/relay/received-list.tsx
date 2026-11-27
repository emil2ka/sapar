"use client";

import { useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmAction } from "@/components/report/confirm-action";
import { DEMO_MODE } from "@/components/report/demo-mode";
import type { RegionPack } from "@/domain/types";
import type { RelayText } from "@/i18n/relay";
import { eventTypeLabels } from "@/i18n/report";
import { useLocale } from "@/i18n/use-locale";
import { EventItem } from "./event-item";
import type { SignedEvent } from "./relay-port";
import { placeLabel } from "./relay-places";
import type { RelayView } from "./relay-state";
import { relayState } from "./relay-store";

type ReceivedListProps = { t: RelayText; view: RelayView; pack: RegionPack | null; now: number };

/** Events that came from other phones, real and demo under separate headings. */
export function ReceivedList({ t, view, pack, now }: ReceivedListProps) {
  const [failed, setFailed] = useState(false);
  const run = (work: Promise<void>) => {
    setFailed(false);
    work.catch(() => setFailed(true));
  };

  const alive = (item: SignedEvent) => Date.parse(item.event.expiresAt) > now;
  const received = newestFirst(view.received.filter(alive));
  const demo = newestFirst(view.demo.filter(alive));

  const list = (items: readonly SignedEvent[]) => (
    <ul className="divide-y divide-line border-y border-line">
      {items.map((item) => (
        <EventItem key={item.event.id} t={t} item={item} pack={pack} now={now}>
          <RemoveButton t={t} item={item} pack={pack} onRemove={() => run(relayState.remove(item.event.id))} />
        </EventItem>
      ))}
    </ul>
  );

  return (
    <section aria-labelledby="relay-received" className="min-w-0 space-y-4">
      <h2 id="relay-received" className="text-xl font-semibold">
        {t.receivedTitle}
      </h2>
      {received.length === 0 ? <p className="text-mute">{t.receivedEmpty}</p> : list(received)}
      {DEMO_MODE && demo.length > 0 ? (
        <>
          <h3 className="pt-4 font-semibold text-warn">{t.receivedDemoTitle}</h3>
          {list(demo)}
        </>
      ) : null}
      {received.length + demo.length > 1 ? (
        <div className="flex flex-wrap">
          <ConfirmAction
            label={t.clear}
            question={t.clearQuestion}
            confirmLabel={t.clearConfirm}
            keepLabel={t.keep}
            onConfirm={() => run(relayState.clear())}
          />
        </div>
      ) : null}
      <p role="status" className="text-danger empty:absolute">
        {failed ? t.errorStore : null}
      </p>
    </section>
  );
}

function RemoveButton({ t, item, pack, onRemove }: { t: RelayText; item: SignedEvent; pack: RegionPack | null; onRemove: () => void }) {
  const locale = useLocale();
  const what = `${eventTypeLabels[locale][item.event.type]}, ${placeLabel(item.event, pack) ?? t.unknownPlace}`;
  return (
    <Button variant="quiet" className="-ml-4" aria-label={t.removeAria(what)} onClick={onRemove}>
      {t.remove}
    </Button>
  );
}

function newestFirst(items: readonly SignedEvent[]): SignedEvent[] {
  // Several phones may have signed one event: it is listed once, as it came by the shortest way.
  const byId = new Map<string, SignedEvent>();
  for (const item of items) {
    const other = byId.get(item.event.id);
    if (other === undefined || item.hops < other.hops) byId.set(item.event.id, item);
  }
  return [...byId.values()].toSorted((a, b) => Date.parse(b.event.observedAt) - Date.parse(a.event.observedAt));
}
