/**
 * IndexedDB implementation of SaparDb (Dexie 4). Same contract as `createMemoryDb()`, checked by the
 * shared conformance suite (tests/unit/db-contract.ts) against fake-indexeddb.
 *
 * Schema versions are explicit: never edit a published `version(n)`; add `version(n + 1)` with an
 * `upgrade()` when stores or indexes change.
 */
import Dexie, { type Table } from "dexie";
import type { SignedEvent } from "@/domain/relay";
import type { Expense, TravelEvent } from "@/domain/types";
import {
  byCreated,
  byObserved,
  checkAccept,
  checkSave,
  createMemoryDb,
  DbError,
  hydrateTrip,
  isDue,
  isLive,
  laterIso,
  sortExpenses,
  toStoredTrip,
  transition,
  type ContingencyRecord,
  type DeviceKeyRecord,
  type SaparDb,
  type StoredPack,
  type StoredTrip,
} from "./db";
import { createOutboxItem, type OutboxAction, type OutboxItem } from "./outbox";

export const DB_NAME = "sapar";

type PackAssetRow = { regionId: string; url: string; version: string; sha256: string; data: ArrayBuffer };
type RelayRow = { id: string; signed: SignedEvent };
type DeviceKeyRow = DeviceKeyRecord & { id: "device" };
type SettingRow = { key: string; value: unknown };

class SaparDexie extends Dexie {
  trips!: Table<StoredTrip, string>;
  expenses!: Table<Expense, string>;
  packs!: Table<StoredPack, string>;
  packAssets!: Table<PackAssetRow, [string, string]>;
  outbox!: Table<OutboxItem, string>;
  events!: Table<TravelEvent, string>;
  contingencies!: Table<ContingencyRecord, [string, number]>;
  relayEvents!: Table<RelayRow, string>;
  deviceKeys!: Table<DeviceKeyRow, string>;
  settings!: Table<SettingRow, string>;

  constructor(name: string, deps?: { indexedDB: IDBFactory; IDBKeyRange: typeof IDBKeyRange }) {
    super(name, deps);
    // v1 (2026-11-25). Indexed fields only; other fields are stored as-is.
    this.version(1).stores({
      trips: "id, updatedAt",
      expenses: "id, tripId",
      packs: "regionId, version",
      packAssets: "[regionId+url], regionId",
      outbox: "id, state, nextAttemptAt, createdAt",
      events: "id, poiId, expiresAt",
      contingencies: "[tripId+revision], tripId",
      relayEvents: "id",
      deviceKeys: "id",
      settings: "key",
    });
  }
}

export type IndexedDbOptions = {
  name?: string;
  /** Inject an IDBFactory (fake-indexeddb in tests). Defaults to the global one. */
  indexedDB?: IDBFactory;
  IDBKeyRange?: typeof IDBKeyRange;
};

export function createIndexedDb(options: IndexedDbOptions = {}): SaparDb & { close(): void; delete(): Promise<void> } {
  const deps =
    options.indexedDB && options.IDBKeyRange ? { indexedDB: options.indexedDB, IDBKeyRange: options.IDBKeyRange } : undefined;
  const db = new SaparDexie(options.name ?? DB_NAME, deps);

  const hydrated = async (id: string) => {
    const trip = await db.trips.get(id);
    return trip ? hydrateTrip(trip, await db.expenses.where("tripId").equals(id).toArray()) : null;
  };
  const touchTrip = async (tripId: string, now: string) => {
    const trip = (await db.trips.get(tripId))!;
    await db.trips.put({ ...trip, updatedAt: laterIso(trip.updatedAt, now) });
  };
  const updateOutbox = (id: string, action: OutboxAction, now: string) =>
    db.transaction("rw", db.outbox, async () => {
      const next = transition(await db.outbox.get(id), id, action, now);
      await db.outbox.put(next);
      return next;
    });

  return {
    kind: "indexeddb",
    close: () => db.close(),
    delete: () => db.delete(),

    getTrip: (id) => db.transaction("r", db.trips, db.expenses, () => hydrated(id)),
    listTrips: () =>
      db.transaction("r", db.trips, db.expenses, async () => {
        const [trips, expenses] = await Promise.all([db.trips.toArray(), db.expenses.toArray()]);
        return trips
          .map((t) => hydrateTrip(t, expenses.filter((e) => e.tripId === t.id)))
          .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
      }),
    saveTrip: (trip) =>
      db.transaction("rw", db.trips, db.expenses, async () => {
        const check = checkSave((await db.trips.get(trip.id)) ?? null, trip);
        if (!check.ok) return check;
        await db.trips.put(toStoredTrip(trip));
        return { ok: true as const, value: (await hydrated(trip.id))! };
      }),
    deleteTrip: (id) =>
      db.transaction("rw", db.trips, db.expenses, db.contingencies, async () => {
        await db.trips.delete(id);
        await db.expenses.where("tripId").equals(id).delete();
        await db.contingencies.where("tripId").equals(id).delete();
      }),

    addExpense: (expense, now) =>
      db.transaction("rw", db.trips, db.expenses, async () => {
        if (!(await db.trips.get(expense.tripId))) {
          return { ok: false as const, code: "not_found" as const, message: `Trip not found: ${expense.tripId}` };
        }
        await db.expenses.put(expense);
        await touchTrip(expense.tripId, now);
        return { ok: true as const, value: (await hydrated(expense.tripId))! };
      }),
    removeExpense: (tripId, expenseId, now) =>
      db.transaction("rw", db.trips, db.expenses, async () => {
        if (!(await db.trips.get(tripId))) {
          return { ok: false as const, code: "not_found" as const, message: `Trip not found: ${tripId}` };
        }
        const existing = await db.expenses.get(expenseId);
        if (existing && existing.tripId === tripId) await db.expenses.delete(expenseId);
        await touchTrip(tripId, now);
        return { ok: true as const, value: (await hydrated(tripId))! };
      }),
    listExpenses: async (tripId) => sortExpenses(await db.expenses.where("tripId").equals(tripId).toArray()),

    acceptTripRevision: (tripId, expectedRevision, nextTrip, opts) =>
      db.transaction("rw", db.trips, db.expenses, async () => {
        const check = checkAccept(await hydrated(tripId), tripId, expectedRevision, nextTrip, opts?.expectedFingerprint);
        if (!check.ok) return check;
        await db.trips.put(toStoredTrip(nextTrip));
        return { ok: true as const, value: (await hydrated(tripId))! };
      }),

    getPack: async (regionId) => (await db.packs.get(regionId)) ?? null,
    listPacks: async () => (await db.packs.toArray()).sort((a, b) => a.regionId.localeCompare(b.regionId)),
    getPackAsset: async (regionId, url) => {
      const row = await db.packAssets.get([regionId, url]);
      return row ? row.data : null;
    },
    commitPack: (pack, assets) =>
      db.transaction("rw", db.packs, db.packAssets, async () => {
        await db.packAssets.where("regionId").equals(pack.regionId).delete();
        await db.packAssets.bulkPut(
          assets.map((a) => ({ regionId: pack.regionId, url: a.url, version: pack.version, sha256: a.sha256, data: a.data })),
        );
        await db.packs.put(pack);
      }),
    deletePack: (regionId) =>
      db.transaction("rw", db.packs, db.packAssets, async () => {
        await db.packs.delete(regionId);
        await db.packAssets.where("regionId").equals(regionId).delete();
      }),

    enqueueReport: (input, now) =>
      db.transaction("rw", db.outbox, async () => {
        const existing = await db.outbox.get(input.payload.id);
        if (existing) return existing;
        const item = createOutboxItem(input, now);
        await db.outbox.add(item);
        return item;
      }),
    getOutboxItem: async (id) => (await db.outbox.get(id)) ?? null,
    listOutbox: async () => (await db.outbox.toArray()).sort(byCreated),
    listDueOutbox: async (now) =>
      (await db.outbox.where("state").anyOf("queued", "sending").toArray()).filter((i) => isDue(i, now)).sort(byCreated),
    claimOutboxItem: (id, now, leaseMs) =>
      db.transaction("rw", db.outbox, async () => {
        const item = await db.outbox.get(id);
        if (!item || !isDue(item, now)) return null;
        const next = transition(item, id, { type: "claim", leaseMs }, now);
        await db.outbox.put(next);
        return next;
      }),
    markRetry: (id, error, nextAttemptAt, now) => updateOutbox(id, { type: "retry", error, nextAttemptAt }, now),
    markFailed: (id, error, now) => updateOutbox(id, { type: "fail", error }, now),
    markNeedsConfirmation: (id, suggested, error, now) => updateOutbox(id, { type: "needs_confirmation", suggested, error }, now),
    confirmReport: (id, candidates, now) => updateOutbox(id, { type: "confirm", candidates }, now),
    submitDraft: (id, now) => updateOutbox(id, { type: "submit" }, now),
    requeueReport: (id, now) => updateOutbox(id, { type: "requeue" }, now),
    commitReportSync: (id, response, now) =>
      db.transaction("rw", db.outbox, db.events, async () => {
        const next = transition(await db.outbox.get(id), id, { type: "ack", response }, now);
        await db.outbox.put(next);
        await db.events.bulkPut(response.events);
        return next;
      }),
    deleteOutboxItem: (id) =>
      db.transaction("rw", db.outbox, async () => {
        const item = await db.outbox.get(id);
        if (item?.state === "sending") throw new DbError("invalid_transition", "Cannot delete a report while it is sending");
        await db.outbox.delete(id);
      }),

    mergeEvents: async (events) => {
      await db.events.bulkPut(events);
    },
    listEvents: async (now) => (await db.events.where("expiresAt").above(now).toArray()).filter((e) => isLive(e, now)).sort(byObserved),
    pruneEvents: (now) =>
      db.transaction("rw", db.events, async () => {
        const expired = (await db.events.toArray()).filter((e) => !isLive(e, now)).map((e) => e.id);
        await db.events.bulkDelete(expired);
        return expired.length;
      }),

    getContingencies: async (tripId, revision) => (await db.contingencies.get([tripId, revision])) ?? null,
    saveContingencies: async (record) => {
      await db.contingencies.put(record);
    },

    getDeviceKey: async () => {
      const row = await db.deviceKeys.get("device");
      if (!row) return null;
      // eslint-disable-next-line @typescript-eslint/no-unused-vars
      const { id, ...key } = row;
      return key;
    },
    saveDeviceKey: async (key) => {
      await db.deviceKeys.put({ ...key, id: "device" });
    },
    putRelayEvents: async (events) => {
      await db.relayEvents.bulkPut(events.map((signed) => ({ id: signed.event.id, signed })));
    },
    listRelayEvents: async () => (await db.relayEvents.toArray()).map((r) => r.signed).sort((a, b) => byObserved(a.event, b.event)),
    deleteRelayEvents: async (ids) => {
      await db.relayEvents.bulkDelete(ids);
    },

    getSetting: async (key) => (await db.settings.get(key))?.value as never,
    setSetting: async (key, value) => {
      await db.settings.put({ key, value });
    },
    deleteSetting: async (key) => {
      await db.settings.delete(key);
    },

    clear: () => db.transaction("rw", db.tables, () => Promise.all(db.tables.map((t) => t.clear())).then(() => undefined)),
  };
}

// ---- Default instance for the app ----

let defaultDb: Promise<SaparDb> | null = null;

/**
 * The app's database: IndexedDB when available and openable, otherwise an in-memory fallback (SSR,
 * private modes that block IndexedDB). Check `db.kind` to warn the user that nothing will persist.
 */
export function getDb(): Promise<SaparDb> {
  defaultDb ??= openDefault();
  return defaultDb;
}

async function openDefault(): Promise<SaparDb> {
  if (typeof indexedDB === "undefined") return createMemoryDb();
  const db = createIndexedDb();
  try {
    await db.getSetting("apiSessionId"); // forces open; throws if IndexedDB is blocked
    return db;
  } catch {
    db.close();
    return createMemoryDb();
  }
}
