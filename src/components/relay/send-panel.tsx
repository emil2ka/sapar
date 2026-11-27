"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { Button, buttonClass } from "@/components/ui/button";
import { DEMO_MODE } from "@/components/report/demo-mode";
import { newUuid } from "@/components/report/new-uuid";
import type { QueuedReport } from "@/components/report/report-state";
import { communityEvent } from "@/domain/events";
import type { RegionPack, TravelEvent } from "@/domain/types";
import type { RelayText } from "@/i18n/relay";
import { ChoiceGroup } from "./choice-group";
import { EventItem } from "./event-item";
import { signOwn } from "./device-key";
import { ownEvents, prepareTransfer, selectOutgoing, type Transfer } from "./outgoing";
import { QrPlayer } from "./qr-player";
import { relay, RelayError, type SignedEvent } from "./relay";
import type { RelayView } from "./relay-state";
import { relayState } from "./relay-store";
import { canRelay } from "./signed-relay";

type SendPanelProps = { t: RelayText; reports: readonly QueuedReport[]; view: RelayView; pack: RegionPack | null; now: number };

/** The transfer is fixed when the code is shown: a changing set would make the other phone start again. */
type Shown = { transfer: Transfer; demo: boolean };

export function SendPanel({ t, reports, view, pack, now }: SendPanelProps) {
  const [group, setGroup] = useState<"real" | "demo">("real");
  const [shown, setShown] = useState<Shown | null>(null);
  const [preparing, setPreparing] = useState(false);
  const [error, setError] = useState<"failed" | "unsupported" | "store" | null>(null);

  const demo = DEMO_MODE && group === "demo";
  const received = demo ? view.demo : view.received;
  const own = useSigned(reports);
  const events = now === 0 || own === null ? [] : selectOutgoing(relay, own, received, new Date(now).toISOString(), demo);

  const show = async () => {
    setPreparing(true);
    setError(null);
    try {
      setShown({ transfer: await prepareTransfer(relay, events), demo });
    } catch (cause) {
      setError(cause instanceof RelayError && cause.code === "unsupported" ? "unsupported" : "failed");
    } finally {
      setPreparing(false);
    }
  };

  const createDemo = () => {
    const place = pack?.pois.find((poi) => poi.id === "charyn") ?? pack?.pois[0];
    if (place === undefined) return;
    const at = new Date().toISOString();
    const event = communityEvent({
      id: `demo-${newUuid()}`,
      poiId: place.id,
      candidate: { type: "parking", severity: "warning", description: t.demoEvent, waitMinutes: null, priceKzt: null },
      reportedAt: at,
      now: at,
    });
    signOwn([{ ...event, source: "demo" }])
      .then(([signed]) => (signed ? relayState.addDemo(signed, at) : Promise.reject(new Error("unsigned"))))
      .catch(() => setError(canRelay() ? "store" : "unsupported"));
  };

  return (
    <section aria-labelledby="relay-send" className="space-y-5">
      <h2 id="relay-send" className="text-xl font-semibold">
        {t.sendTitle}
      </h2>
      {DEMO_MODE ? (
        <div className="space-y-2">
          <ChoiceGroup
            name="relay-group"
            legend={t.groupLabel}
            value={group}
            options={[
              { value: "real", label: t.groupReal },
              { value: "demo", label: t.groupDemo },
            ]}
            onChange={(next) => {
              setGroup(next);
              setShown(null);
              setError(null);
            }}
          />
          {demo ? <p className="text-sm text-warn">{t.demoHint}</p> : null}
        </div>
      ) : null}

      {shown === null ? null : <QrPlayer t={t} frames={shown.transfer.frames} demo={shown.demo} />}
      {shown !== null && shown.transfer.omitted > 0 ? <p className="text-sm text-warn">{t.omitted(shown.transfer.omitted)}</p> : null}

      {events.length === 0 && shown === null ? (
        <div className="space-y-4">
          <p className="max-w-prose text-mute">{demo ? t.sendEmptyDemo : t.sendEmpty}</p>
          {demo ? null : (
            <Link href="/report" className={buttonClass("secondary")}>
              {t.toReport}
            </Link>
          )}
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        {shown !== null ? (
          <Button variant="secondary" onClick={() => setShown(null)}>
            {t.hide}
          </Button>
        ) : events.length > 0 ? (
          <Button disabled={preparing} onClick={() => void show()}>
            {preparing ? t.preparing : t.show}
          </Button>
        ) : null}
        {demo && shown === null ? (
          <Button variant="secondary" disabled={pack === null} onClick={createDemo}>
            {t.demoCreate}
          </Button>
        ) : null}
      </div>
      <p role="status" className="text-danger empty:absolute">
        {error === null ? null : error === "unsupported" ? t.sendUnsupported : error === "store" ? t.errorStore : t.sendFailed}
      </p>

      {events.length > 0 ? (
        <div>
          <p className="max-w-prose text-sm text-mute">{t.sendWhat}</p>
          <ul className="mt-3 divide-y divide-line border-y border-line">
            {(shown?.transfer.sent ?? events).map((item) => (
              <EventItem key={`${item.event.id}|${item.publicKey}`} t={t} item={item} pack={pack} now={now} />
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

/** Own events signed with this phone's key; null while signing. Without signatures nothing of its own is sent. */
function useSigned(reports: readonly QueuedReport[]): SignedEvent[] | null {
  const drafts = useMemo(() => ownEvents(reports), [reports]);
  const [signed, setSigned] = useState<{ drafts: readonly TravelEvent[]; events: SignedEvent[] } | null>(null);
  useEffect(() => {
    let live = true;
    const done = (events: SignedEvent[]) => live && setSigned({ drafts, events });
    (canRelay() ? signOwn(drafts) : Promise.resolve([])).then(done, () => done([]));
    return () => {
      live = false;
    };
  }, [drafts]);
  return signed?.drafts === drafts ? signed.events : null;
}
