/**
 * Conformance suite for every SaparDb implementation (memory, IndexedDB). Imported by *.test.ts files.
 */
import { describe, expect, it } from "vitest";
import type { EventCandidate, ReportPayload } from "@/domain/contracts";
import { acceptProposal, createTrip, planTrip, replan, tripFingerprint } from "@/domain/planner";
import type { Expense, Plan, TravelEvent, Trip } from "@/domain/types";
import { DEMO_PACK } from "@/data/fixtures/almaty-demo";
import { DEMO_NOW, DEMO_TRIP_INPUT } from "@/data/fixtures/demo-trip-input";
import type { SaparDb, StoredPack } from "@/lib/db";
import { OutboxTransitionError } from "@/lib/outbox";

export const T0 = "2026-12-05T02:00:00.000Z";
export const T1 = "2026-12-05T03:00:00.000Z";
export const T2 = "2026-12-05T04:00:00.000Z";

export function demoPlan(): Plan {
  const result = planTrip(DEMO_TRIP_INPUT, DEMO_PACK, DEMO_NOW);
  if (!result.ok || result.plans.length === 0) throw new Error("demo plan expected");
  return result.plans[0];
}

export function demoTrip(id = "trip-1"): Trip {
  return createTrip(id, DEMO_TRIP_INPUT, demoPlan(), T0);
}

export function expense(id: string, tripId = "trip-1", amountKzt = 5_000, createdAt = T1): Expense {
  return { id, tripId, category: "fuel", amountKzt, createdAt };
}

export const CANDIDATE: EventCandidate = {
  type: "parking",
  severity: "warning",
  description: "Парковка переполнена",
  waitMinutes: null,
  priceKzt: null,
};

export function payload(id: string, overrides: Partial<ReportPayload> = {}): ReportPayload {
  return { id, poiId: "charyn", text: "Парковка забита", candidates: [CANDIDATE], createdAt: T0, ...overrides };
}

export function event(id: string, expiresAt: string, observedAt = T0): TravelEvent {
  return {
    id,
    poiId: "charyn",
    type: "crowd",
    severity: "info",
    status: "unverified",
    confidence: 0.4,
    observedAt,
    expiresAt,
    source: "community",
    description: "Много людей",
  };
}

export function storedPack(version: string, packOverride = DEMO_PACK): StoredPack {
  return { regionId: "almaty", version, pack: { ...packOverride, version }, readyAt: T0, bytes: 10, sourceUrl: "/packs/almaty/pack.json" };
}

const bytes = (text: string) => new TextEncoder().encode(text).buffer as ArrayBuffer;
const text = (data: ArrayBuffer | null) => (data ? new TextDecoder().decode(data) : null);

export function runDbContract(name: string, makeDb: () => Promise<SaparDb> | SaparDb) {
  describe(`SaparDb contract: ${name}`, () => {
    describe("trips and expenses", () => {
      it("saves, hydrates expenses from the canonical store and lists trips", async () => {
        const db = await makeDb();
        expect(await db.getTrip("trip-1")).toBeNull();
        const saved = await db.saveTrip({ ...demoTrip(), expenses: [expense("ignored")] });
        expect(saved.ok).toBe(true);
        expect((await db.getTrip("trip-1"))!.expenses).toEqual([]); // trip.expenses is ignored

        await db.addExpense(expense("e2", "trip-1", 2_000, T2), T2);
        const after = await db.addExpense(expense("e1", "trip-1", 1_000, T1), T1);
        expect(after.ok && after.value.expenses.map((e) => e.id)).toEqual(["e1", "e2"]);
        const trip = (await db.getTrip("trip-1"))!;
        expect(trip.expenses.map((e) => e.id)).toEqual(["e1", "e2"]);
        expect(trip.updatedAt).toBe(T2); // never moves backwards

        await db.saveTrip({ ...demoTrip("trip-2"), updatedAt: "2026-12-06T00:00:00.000Z" });
        expect((await db.listTrips()).map((t) => t.id)).toEqual(["trip-2", "trip-1"]);
      });

      it("returns copies, not references", async () => {
        const db = await makeDb();
        const trip = demoTrip();
        await db.saveTrip(trip);
        trip.visitedPoiIds.push("mutated");
        const loaded = (await db.getTrip("trip-1"))!;
        expect(loaded.visitedPoiIds).toEqual([]);
        loaded.visitedPoiIds.push("mutated");
        expect((await db.getTrip("trip-1"))!.visitedPoiIds).toEqual([]);
      });

      it("removes expenses and bumps updatedAt; unknown trip → not_found", async () => {
        const db = await makeDb();
        await db.saveTrip(demoTrip());
        await db.addExpense(expense("e1"), T1);
        const removed = await db.removeExpense("trip-1", "e1", T2);
        expect(removed.ok && removed.value.expenses).toEqual([]);
        expect((await db.getTrip("trip-1"))!.updatedAt).toBe(T2);
        expect(await db.addExpense(expense("x", "nope"), T1)).toMatchObject({ ok: false, code: "not_found" });
        expect(await db.listExpenses("trip-1")).toEqual([]);
      });

      it("saveTrip refuses to overwrite a different revision", async () => {
        const db = await makeDb();
        const trip = demoTrip();
        await db.saveTrip(trip);
        const other = { ...trip, activePlan: { ...trip.activePlan, revision: trip.activePlan.revision + 1 } };
        expect(await db.saveTrip(other)).toMatchObject({ ok: false, code: "stale_revision" });
        expect(await db.saveTrip({ ...trip, currentMinute: 600 })).toMatchObject({ ok: true });
      });

      it("deleteTrip removes the trip, its expenses and contingency cache", async () => {
        const db = await makeDb();
        await db.saveTrip(demoTrip());
        await db.saveTrip(demoTrip("trip-2"));
        await db.addExpense(expense("e1"), T1);
        await db.addExpense(expense("e2", "trip-2"), T1);
        await db.saveContingencies({ tripId: "trip-1", revision: 1, fingerprint: "f", eventsKey: "", computedAt: T0, contingencies: [] });
        await db.deleteTrip("trip-1");
        expect(await db.getTrip("trip-1")).toBeNull();
        expect(await db.listExpenses("trip-1")).toEqual([]);
        expect(await db.getContingencies("trip-1", 1)).toBeNull();
        expect((await db.listExpenses("trip-2")).map((e) => e.id)).toEqual(["e2"]);
      });
    });

    describe("acceptTripRevision", () => {
      async function setup() {
        const db = await makeDb();
        const trip = demoTrip();
        await db.saveTrip(trip);
        const result = replan(trip, DEMO_PACK, [], { budgetKzt: 90_000 }, T1);
        if (!result.ok) throw new Error(result.message);
        const accepted = acceptProposal(trip, result.proposal, T1);
        if (!accepted.ok) throw new Error(accepted.message);
        return { db, trip, proposal: result.proposal, next: accepted.trip };
      }

      it("accepts the next revision and keeps canonical expenses", async () => {
        const { db, trip, proposal, next } = await setup();
        await db.addExpense(expense("e1"), T1);
        // Fingerprint changed because of the new expense → stale.
        const stale = await db.acceptTripRevision(trip.id, trip.activePlan.revision, next, {
          expectedFingerprint: proposal.fingerprint,
        });
        expect(stale).toMatchObject({ ok: false, code: "stale_revision" });
        const ok = await db.acceptTripRevision(trip.id, trip.activePlan.revision, next);
        expect(ok.ok).toBe(true);
        const loaded = (await db.getTrip(trip.id))!;
        expect(loaded.activePlan.revision).toBe(trip.activePlan.revision + 1);
        expect(loaded.expenses.map((e) => e.id)).toEqual(["e1"]);
      });

      it("rejects a stale revision and changes nothing", async () => {
        const { db, trip, proposal, next } = await setup();
        expect(
          (await db.acceptTripRevision(trip.id, trip.activePlan.revision, next, { expectedFingerprint: proposal.fingerprint })).ok,
        ).toBe(true);
        const again = await db.acceptTripRevision(trip.id, trip.activePlan.revision, next);
        expect(again).toMatchObject({ ok: false, code: "stale_revision" });
        expect((await db.getTrip(trip.id))!.activePlan.revision).toBe(next.activePlan.revision);
      });

      it("fingerprint check uses the stored trip", async () => {
        const { db, trip, proposal } = await setup();
        expect(tripFingerprint((await db.getTrip(trip.id))!)).toBe(proposal.fingerprint);
      });

      it("unknown trip → not_found; non-increasing revision → invalid_input", async () => {
        const { db, trip, next } = await setup();
        expect(await db.acceptTripRevision("nope", 1, { ...next, id: "nope" })).toMatchObject({ code: "not_found" });
        expect(await db.acceptTripRevision(trip.id, trip.activePlan.revision, trip)).toMatchObject({ code: "invalid_input" });
      });
    });

    describe("packs", () => {
      it("commitPack swaps pack and assets atomically; old version until then", async () => {
        const db = await makeDb();
        expect(await db.getPack("almaty")).toBeNull();
        await db.commitPack(storedPack("v1"), [{ url: "/a.geojson", sha256: "x", data: bytes("old") }]);
        expect((await db.getPack("almaty"))!.version).toBe("v1");
        expect(text(await db.getPackAsset("almaty", "/a.geojson"))).toBe("old");

        await db.commitPack(storedPack("v2"), [{ url: "/b.geojson", sha256: "y", data: bytes("new") }]);
        expect((await db.getPack("almaty"))!.version).toBe("v2");
        expect((await db.getPack("almaty"))!.pack.version).toBe("v2");
        expect(await db.getPackAsset("almaty", "/a.geojson")).toBeNull();
        expect(text(await db.getPackAsset("almaty", "/b.geojson"))).toBe("new");
        expect((await db.listPacks()).map((p) => p.version)).toEqual(["v2"]);

        await db.deletePack("almaty");
        expect(await db.getPack("almaty")).toBeNull();
        expect(await db.getPackAsset("almaty", "/b.geojson")).toBeNull();
      });
    });

    describe("outbox", () => {
      it("enqueue is idempotent by report UUID", async () => {
        const db = await makeDb();
        const id = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
        const first = await db.enqueueReport({ payload: payload(id), confirmed: true }, T0);
        const second = await db.enqueueReport({ payload: payload(id, { text: "другой" }), confirmed: false }, T1);
        expect(second).toEqual(first);
        expect(await db.listOutbox()).toHaveLength(1);
        expect(first).toMatchObject({ state: "queued", attempts: 0, demo: false, confirmed: true });
        expect(first.payload.demo).toBe(false);
      });

      it("runs queued → sending → synced and merges events atomically", async () => {
        const db = await makeDb();
        const id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
        await db.enqueueReport({ payload: payload(id), confirmed: true }, T0);
        expect((await db.listDueOutbox(T0)).map((i) => i.id)).toEqual([id]);
        const claimed = await db.claimOutboxItem(id, T0, 60_000);
        expect(claimed).toMatchObject({ state: "sending", attempts: 1 });
        expect(await db.claimOutboxItem(id, T0, 60_000)).toBeNull(); // second tab cannot claim it
        expect(await db.listDueOutbox(T0)).toEqual([]);

        const synced = await db.commitReportSync(id, { reportId: id, events: [event("srv-1", T2)] }, T0);
        expect(synced).toMatchObject({ state: "synced", syncedAt: T0, serverEventIds: ["srv-1"] });
        expect((await db.listEvents(T0)).map((e) => e.id)).toEqual(["srv-1"]);
        await expect(db.commitReportSync(id, { reportId: id, events: [] }, T0)).rejects.toBeInstanceOf(OutboxTransitionError);
      });

      it("expired sending lease makes the item due again", async () => {
        const db = await makeDb();
        const id = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";
        await db.enqueueReport({ payload: payload(id), confirmed: true }, T0);
        await db.claimOutboxItem(id, T0, 60_000);
        expect(await db.listDueOutbox("2026-12-05T02:00:30.000Z")).toEqual([]);
        expect((await db.listDueOutbox("2026-12-05T02:01:00.000Z")).map((i) => i.id)).toEqual([id]);
        expect(await db.claimOutboxItem(id, "2026-12-05T02:01:00.000Z", 60_000)).toMatchObject({ attempts: 2 });
      });

      it("retry, fail, requeue, needs_confirmation and confirm", async () => {
        const db = await makeDb();
        const id = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
        await db.enqueueReport({ payload: payload(id, { candidates: [] }), confirmed: false }, T0);
        await db.claimOutboxItem(id, T0, 60_000);
        const retry = await db.markRetry(id, { code: "network", message: "offline" }, T1, T0);
        expect(retry).toMatchObject({ state: "queued", nextAttemptAt: T1, lastError: { code: "network" } });
        expect(await db.listDueOutbox(T0)).toEqual([]);

        await db.claimOutboxItem(id, T1, 60_000);
        // Unconfirmed report cannot be acked: it must go through confirmation first.
        await expect(db.commitReportSync(id, { reportId: id, events: [] }, T1)).rejects.toBeInstanceOf(OutboxTransitionError);
        const pending = await db.markNeedsConfirmation(id, [CANDIDATE], null, T1);
        expect(pending).toMatchObject({ state: "needs_confirmation", suggested: [CANDIDATE] });
        expect(await db.listDueOutbox(T2)).toEqual([]);

        const confirmed = await db.confirmReport(id, [CANDIDATE], T2);
        expect(confirmed).toMatchObject({ state: "queued", confirmed: true, nextAttemptAt: T2 });
        expect(confirmed.payload.candidates).toEqual([CANDIDATE]);

        await db.claimOutboxItem(id, T2, 60_000);
        const failed = await db.markFailed(id, { code: "invalid_input", message: "bad", status: 400 }, T2);
        expect(failed.state).toBe("failed");
        expect(await db.listDueOutbox(T2)).toEqual([]);
        expect((await db.requeueReport(id, T2)).state).toBe("queued");
      });

      it("drafts are not due until submitted; deleting a sending item is refused", async () => {
        const db = await makeDb();
        const id = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee";
        await db.enqueueReport({ payload: payload(id), confirmed: true, draft: true }, T0);
        expect(await db.listDueOutbox(T1)).toEqual([]);
        expect((await db.submitDraft(id, T1)).state).toBe("queued");
        await db.claimOutboxItem(id, T1, 60_000);
        await expect(db.deleteOutboxItem(id)).rejects.toThrow();
        await expect(db.markRetry("missing", { code: "x", message: "x" }, T1, T1)).rejects.toThrow(/not found/);
      });

      it("demo flag is forced onto the payload", async () => {
        const db = await makeDb();
        const id = "ffffffff-ffff-4fff-8fff-ffffffffffff";
        const item = await db.enqueueReport({ payload: payload(id, { demo: true }), confirmed: true }, T0);
        expect(item.demo).toBe(true);
        expect((await db.getOutboxItem(id))!.payload.demo).toBe(true);
      });
    });

    describe("events", () => {
      it("merges by id, hides and prunes expired events", async () => {
        const db = await makeDb();
        await db.mergeEvents([event("a", T1), event("b", T2, T1)]);
        await db.mergeEvents([{ ...event("a", T2), status: "confirmed" }]);
        const live = await db.listEvents(T0);
        expect(live.map((e) => [e.id, e.status])).toEqual([
          ["a", "confirmed"],
          ["b", "unverified"],
        ]);
        await db.mergeEvents([event("c", T1)]);
        expect((await db.listEvents(T1)).map((e) => e.id)).toEqual(["a", "b"]);
        expect(await db.pruneEvents(T1)).toBe(1);
        expect(await db.pruneEvents(T1)).toBe(0);
      });
    });

    describe("contingencies, relay, settings, clear", () => {
      it("caches contingencies per trip revision", async () => {
        const db = await makeDb();
        const record = { tripId: "trip-1", revision: 2, fingerprint: "fp", eventsKey: "k", computedAt: T0, contingencies: [] };
        await db.saveContingencies(record);
        expect(await db.getContingencies("trip-1", 2)).toEqual(record);
        expect(await db.getContingencies("trip-1", 1)).toBeNull();
      });

      it("stores relay events by event id and the device key", async () => {
        const db = await makeDb();
        const signed = (id: string, hops: number) => ({ event: event(id, T2), polarity: "present" as const, publicKey: "pk", signature: "sig", hops });
        await db.putRelayEvents([signed("r1", 1), signed("r2", 1)]);
        await db.putRelayEvents([signed("r1", 3)]);
        expect((await db.listRelayEvents()).map((e) => [e.event.id, e.hops])).toEqual([
          ["r1", 3],
          ["r2", 1],
        ]);
        await db.deleteRelayEvents(["r1"]);
        expect((await db.listRelayEvents()).map((e) => e.event.id)).toEqual(["r2"]);

        expect(await db.getDeviceKey()).toBeNull();
        const pair = (await crypto.subtle.generateKey({ name: "ECDSA", namedCurve: "P-256" }, false, ["sign", "verify"])) as CryptoKeyPair;
        await db.saveDeviceKey({ publicKey: "pk", privateKey: pair.privateKey, publicCryptoKey: pair.publicKey, createdAt: T0 });
        const key = (await db.getDeviceKey())!;
        expect(key.publicKey).toBe("pk");
        const sig = await crypto.subtle.sign({ name: "ECDSA", hash: "SHA-256" }, key.privateKey, bytes("x"));
        expect(await crypto.subtle.verify({ name: "ECDSA", hash: "SHA-256" }, key.publicCryptoKey, sig, bytes("x"))).toBe(true);
      });

      it("typed settings and clear()", async () => {
        const db = await makeDb();
        expect(await db.getSetting("apiSessionId")).toBeUndefined();
        await db.setSetting("apiSessionId", "s-1");
        await db.setSetting("ui.onboarded", { done: true });
        expect(await db.getSetting("apiSessionId")).toBe("s-1");
        expect(await db.getSetting("ui.onboarded")).toEqual({ done: true });
        await db.deleteSetting("apiSessionId");
        expect(await db.getSetting("apiSessionId")).toBeUndefined();

        await db.saveTrip(demoTrip());
        await db.mergeEvents([event("a", T2)]);
        await db.clear();
        expect(await db.listTrips()).toEqual([]);
        expect(await db.listEvents(T0)).toEqual([]);
        expect(await db.getSetting("ui.onboarded")).toBeUndefined();
      });
    });
  });
}
