/**
 * Storage port for the client (INTEGRATION.md §3, AGENTS.md §11). All methods are async; related writes
 * are atomic. Two implementations share these rules: `createMemoryDb()` (tests, SSR, no IndexedDB)
 * and `createIndexedDb()` in `./idb` (Dexie). UI code depends on `SaparDb` only.
 *
 * Rules:
 * - The expense store is canonical. `getTrip` hydrates `Trip.expenses` from it; `saveTrip` and
 *   `acceptTripRevision` ignore the `expenses` field of the trip they receive.
 * - A trip revision only moves forward through `acceptTripRevision` (stale check in the same transaction).
 * - A pack is visible only after `commitPack`, which swaps pack + assets in one transaction; the old
 *   pack stays until then.
 * - The outbox follows the state machine in `./outbox`.
 * - Events merge by id (server is authoritative for its own events). `listEvents` hides expired ones.
 *   Pack snapshot events live in the pack: pass `[...pack.events, ...await db.listEvents(now)]` to replan.
 */
import type { EventCandidate, ReportResponse } from "@/domain/contracts";
import { tripFingerprint } from "@/domain/planner";
import type { SignedEvent } from "@/domain/relay";
import type { Contingency } from "@/domain/resilience";
import type { Expense, RegionPack, TravelEvent, Trip } from "@/domain/types";
import {
  applyOutboxAction,
  createOutboxItem,
  isDue,
  type NewOutboxItem,
  type OutboxAction,
  type OutboxError,
  type OutboxItem,
} from "./outbox";

// ---- Records ----

/** Trip as stored: expenses live in their own store. */
export type StoredTrip = Omit<Trip, "expenses">;

export type StoredPack = {
  regionId: string;
  version: string;
  pack: RegionPack;
  /** ISO time the pack was verified and committed. */
  readyAt: string;
  /** Total bytes of pack.json + assets. */
  bytes: number;
  /** Where it came from, e.g. "/packs/almaty/pack.json". */
  sourceUrl: string;
};

/** Asset content keyed by its `pack.assets[].url`. */
export type PackAssetData = { url: string; sha256: string; data: ArrayBuffer };

export type ContingencyRecord = {
  tripId: string;
  revision: number;
  /** tripFingerprint(trip) the contingencies were computed from. */
  fingerprint: string;
  /** Caller-defined key of the event set used (e.g. sorted event ids). Recompute when it changes. */
  eventsKey: string;
  computedAt: string;
  contingencies: Contingency[];
};

/**
 * Device pseudonym for relay signatures (N7): `keyPair` from `createDeviceKeyPair()` (private key
 * non-extractable, stored as a CryptoKey by structured clone), `publicKey` from `exportPublicKey()`.
 */
export type DeviceKeyRecord = { publicKey: string; keyPair: CryptoKeyPair; createdAt: string };

/** Typed settings. `ui.*` keys are free for the UI (JSON-serializable values). */
export type Settings = {
  /** Anonymous API session id, sent as X-Sapar-Session. */
  apiSessionId: string;
  /** Last `serverTime` from GET /api/events, passed back as `since`. */
  eventsCursor: string;
  lastEventsSyncAt: string;
  lastOutboxSyncAt: string;
  activeTripId: string;
  locale: "ru" | "kk" | "en";
} & { [key: `ui.${string}`]: unknown };
export type SettingKey = keyof Settings & string;

export type DbFailureCode = "not_found" | "stale_revision" | "invalid_input";
export type DbResult<T> = { ok: true; value: T } | { ok: false; code: DbFailureCode; message: string };

export class DbError extends Error {
  constructor(
    readonly code: "not_found" | "invalid_transition" | "invalid_input",
    message: string,
  ) {
    super(message);
    this.name = "DbError";
  }
}

// ---- Port ----

export interface SaparDb {
  readonly kind: "memory" | "indexeddb";

  // Trips
  /** Trip with `expenses` hydrated from the expense store (sorted by createdAt, then id). */
  getTrip(id: string): Promise<Trip | null>;
  /** All trips, most recently updated first, hydrated. */
  listTrips(): Promise<Trip[]>;
  /**
   * Insert or update a trip at its CURRENT revision (position, visited stops, status changes).
   * Fails with stale_revision if a stored trip has a different `activePlan.revision`: new revisions go
   * through acceptTripRevision. `trip.expenses` is ignored.
   */
  saveTrip(trip: Trip): Promise<DbResult<Trip>>;
  /** Deletes the trip, its expenses and its contingency cache. */
  deleteTrip(id: string): Promise<void>;

  // Expenses (canonical store). Each call also bumps trip.updatedAt in the same transaction.
  addExpense(expense: Expense, now: string): Promise<DbResult<Trip>>;
  removeExpense(tripId: string, expenseId: string, now: string): Promise<DbResult<Trip>>;
  listExpenses(tripId: string): Promise<Expense[]>;

  /**
   * Atomically replace the trip with `nextTrip` (from acceptProposal) if the stored revision still equals
   * `expectedRevision` and, when given, the stored trip (with hydrated expenses) still has
   * `expectedFingerprint` (Proposal.fingerprint). Otherwise stale_revision and nothing changes.
   */
  acceptTripRevision(
    tripId: string,
    expectedRevision: number,
    nextTrip: Trip,
    options?: { expectedFingerprint?: string },
  ): Promise<DbResult<Trip>>;

  // Packs
  getPack(regionId: string): Promise<StoredPack | null>;
  listPacks(): Promise<StoredPack[]>;
  /** Asset bytes of the ready pack of a region. */
  getPackAsset(regionId: string, url: string): Promise<ArrayBuffer | null>;
  /** One transaction: new pack + its assets become ready, the previous version and its assets go. */
  commitPack(pack: StoredPack, assets: PackAssetData[]): Promise<void>;
  deletePack(regionId: string): Promise<void>;

  // Outbox (report UUID = key)
  /** Idempotent by payload.id: an existing item is returned unchanged. */
  enqueueReport(input: NewOutboxItem, now: string): Promise<OutboxItem>;
  getOutboxItem(id: string): Promise<OutboxItem | null>;
  /** All items, oldest first. */
  listOutbox(): Promise<OutboxItem[]>;
  /** Queued items (and sending items with an expired lease) due at `now`, oldest first. */
  listDueOutbox(now: string): Promise<OutboxItem[]>;
  /** Atomically claim a due item (→ sending). Null if it is no longer due (e.g. another tab took it). */
  claimOutboxItem(id: string, now: string, leaseMs: number): Promise<OutboxItem | null>;
  /** sending → queued with backoff. */
  markRetry(id: string, error: OutboxError, nextAttemptAt: string, now: string): Promise<OutboxItem>;
  /** sending → failed (permanent). */
  markFailed(id: string, error: OutboxError, now: string): Promise<OutboxItem>;
  /** sending → needs_confirmation with extraction suggestions (empty + error → manual classification). */
  markNeedsConfirmation(
    id: string,
    suggested: EventCandidate[],
    error: OutboxError | null,
    now: string,
  ): Promise<OutboxItem>;
  /** User confirmed candidates: draft stays draft, needs_confirmation/queued → queued (due now). */
  confirmReport(id: string, candidates: EventCandidate[], now: string): Promise<OutboxItem>;
  /** draft → queued. */
  submitDraft(id: string, now: string): Promise<OutboxItem>;
  /** failed → queued (manual retry). */
  requeueReport(id: string, now: string): Promise<OutboxItem>;
  /** One transaction: sending → synced and the returned events merged into the event store. */
  commitReportSync(id: string, response: ReportResponse, now: string): Promise<OutboxItem>;
  /** Removes an item that is not being sent. */
  deleteOutboxItem(id: string): Promise<void>;

  // Events
  /** Upsert by id. */
  mergeEvents(events: TravelEvent[]): Promise<void>;
  /** Events with expiresAt > now, oldest observation first. */
  listEvents(now: string): Promise<TravelEvent[]>;
  /** Deletes events that expired before `now`; returns how many. */
  pruneEvents(now: string): Promise<number>;

  // Plan B cache
  getContingencies(tripId: string, revision: number): Promise<ContingencyRecord | null>;
  saveContingencies(record: ContingencyRecord): Promise<void>;

  // Relay (N7)
  getDeviceKey(): Promise<DeviceKeyRecord | null>;
  saveDeviceKey(key: DeviceKeyRecord): Promise<void>;
  /** Upsert by event.event.id (G-Set: merge with mergeRelay first, then store the result). */
  putRelayEvents(events: SignedEvent[]): Promise<void>;
  listRelayEvents(): Promise<SignedEvent[]>;
  deleteRelayEvents(eventIds: string[]): Promise<void>;

  // Settings
  getSetting<K extends SettingKey>(key: K): Promise<Settings[K] | undefined>;
  setSetting<K extends SettingKey>(key: K, value: Settings[K]): Promise<void>;
  deleteSetting(key: SettingKey): Promise<void>;

  /** Wipes everything (demo reset / "clear data"). */
  clear(): Promise<void>;
}

// ---- Shared pure helpers (used by every implementation) ----

export function sortExpenses(expenses: Expense[]): Expense[] {
  return [...expenses].sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

export function toStoredTrip(trip: Trip): StoredTrip {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { expenses, ...rest } = trip;
  return rest;
}

export function hydrateTrip(trip: StoredTrip, expenses: Expense[]): Trip {
  return { ...trip, expenses: sortExpenses(expenses) };
}

export function laterIso(a: string, b: string): string {
  return Date.parse(a) >= Date.parse(b) ? a : b;
}

/** Decides an acceptTripRevision call given the stored (hydrated) trip. */
export function checkAccept(
  stored: Trip | null,
  tripId: string,
  expectedRevision: number,
  nextTrip: Trip,
  expectedFingerprint: string | undefined,
): DbResult<null> {
  if (!stored) return { ok: false, code: "not_found", message: `Trip not found: ${tripId}` };
  if (nextTrip.id !== tripId) return { ok: false, code: "invalid_input", message: "nextTrip.id does not match tripId" };
  if (nextTrip.activePlan.revision <= expectedRevision) {
    return { ok: false, code: "invalid_input", message: "nextTrip must have a newer revision" };
  }
  if (stored.activePlan.revision !== expectedRevision) {
    return { ok: false, code: "stale_revision", message: "Поездка уже изменилась: пересчитайте предложение" };
  }
  if (expectedFingerprint !== undefined && tripFingerprint(stored) !== expectedFingerprint) {
    return { ok: false, code: "stale_revision", message: "Поездка уже изменилась: пересчитайте предложение" };
  }
  return { ok: true, value: null };
}

export function checkSave(stored: StoredTrip | null, trip: Trip): DbResult<null> {
  if (stored && stored.activePlan.revision !== trip.activePlan.revision) {
    return { ok: false, code: "stale_revision", message: "Сохраняемая поездка устарела: перечитайте её" };
  }
  return { ok: true, value: null };
}

export function transition(item: OutboxItem | null | undefined, id: string, action: OutboxAction, now: string) {
  if (!item) throw new DbError("not_found", `Outbox item not found: ${id}`);
  return applyOutboxAction(item, action, now);
}

export function byCreated(a: OutboxItem, b: OutboxItem): number {
  return a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id);
}

export function isLive(event: TravelEvent, now: string): boolean {
  return Date.parse(event.expiresAt) > Date.parse(now);
}

export function byObserved(a: TravelEvent, b: TravelEvent): number {
  return a.observedAt.localeCompare(b.observedAt) || a.id.localeCompare(b.id);
}

export { isDue };

// ---- In-memory implementation ----

/**
 * Map-backed SaparDb. Values are structured-cloned on the way in and out, like IndexedDB, so callers
 * can never mutate stored state by reference. Every method body runs synchronously after its first
 * line, which makes each call atomic within one JS realm.
 */
export function createMemoryDb(): SaparDb {
  const trips = new Map<string, StoredTrip>();
  const expenses = new Map<string, Expense>();
  const packs = new Map<string, StoredPack>();
  const assets = new Map<string, PackAssetData>(); // key `${regionId}|${url}` for the ready version
  const outbox = new Map<string, OutboxItem>();
  const events = new Map<string, TravelEvent>();
  const contingencies = new Map<string, ContingencyRecord>(); // `${tripId}|${revision}`
  const relay = new Map<string, SignedEvent>();
  const settings = new Map<string, unknown>();
  let deviceKey: DeviceKeyRecord | null = null;

  const clone = <T>(value: T): T => structuredClone(value);
  const tripExpenses = (tripId: string) => [...expenses.values()].filter((e) => e.tripId === tripId);
  const hydrated = (id: string): Trip | null => {
    const trip = trips.get(id);
    return trip ? clone(hydrateTrip(trip, tripExpenses(id))) : null;
  };
  const updateOutbox = (id: string, action: OutboxAction, now: string): OutboxItem => {
    const next = transition(outbox.get(id), id, action, now);
    outbox.set(id, clone(next));
    return clone(next);
  };
  const touchTrip = (tripId: string, now: string) => {
    const trip = trips.get(tripId)!;
    trips.set(tripId, { ...trip, updatedAt: laterIso(trip.updatedAt, now) });
  };

  return {
    kind: "memory",

    async getTrip(id) {
      return hydrated(id);
    },
    async listTrips() {
      return [...trips.keys()]
        .map((id) => hydrated(id)!)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id));
    },
    async saveTrip(trip) {
      const check = checkSave(trips.get(trip.id) ?? null, trip);
      if (!check.ok) return check;
      trips.set(trip.id, clone(toStoredTrip(trip)));
      return { ok: true, value: hydrated(trip.id)! };
    },
    async deleteTrip(id) {
      trips.delete(id);
      for (const e of tripExpenses(id)) expenses.delete(e.id);
      for (const key of [...contingencies.keys()]) if (key.startsWith(`${id}|`)) contingencies.delete(key);
    },

    async addExpense(expense, now) {
      if (!trips.has(expense.tripId)) return { ok: false, code: "not_found", message: `Trip not found: ${expense.tripId}` };
      expenses.set(expense.id, clone(expense));
      touchTrip(expense.tripId, now);
      return { ok: true, value: hydrated(expense.tripId)! };
    },
    async removeExpense(tripId, expenseId, now) {
      if (!trips.has(tripId)) return { ok: false, code: "not_found", message: `Trip not found: ${tripId}` };
      const existing = expenses.get(expenseId);
      if (existing && existing.tripId === tripId) expenses.delete(expenseId);
      touchTrip(tripId, now);
      return { ok: true, value: hydrated(tripId)! };
    },
    async listExpenses(tripId) {
      return clone(sortExpenses(tripExpenses(tripId)));
    },

    async acceptTripRevision(tripId, expectedRevision, nextTrip, options) {
      const check = checkAccept(hydrated(tripId), tripId, expectedRevision, nextTrip, options?.expectedFingerprint);
      if (!check.ok) return check;
      trips.set(tripId, clone(toStoredTrip(nextTrip)));
      return { ok: true, value: hydrated(tripId)! };
    },

    async getPack(regionId) {
      const pack = packs.get(regionId);
      return pack ? clone(pack) : null;
    },
    async listPacks() {
      return clone([...packs.values()].sort((a, b) => a.regionId.localeCompare(b.regionId)));
    },
    async getPackAsset(regionId, url) {
      const asset = assets.get(`${regionId}|${url}`);
      return asset ? asset.data.slice(0) : null;
    },
    async commitPack(pack, newAssets) {
      for (const key of [...assets.keys()]) if (key.startsWith(`${pack.regionId}|`)) assets.delete(key);
      for (const a of newAssets) assets.set(`${pack.regionId}|${a.url}`, { ...a, data: a.data.slice(0) });
      packs.set(pack.regionId, clone(pack));
    },
    async deletePack(regionId) {
      packs.delete(regionId);
      for (const key of [...assets.keys()]) if (key.startsWith(`${regionId}|`)) assets.delete(key);
    },

    async enqueueReport(input, now) {
      const existing = outbox.get(input.payload.id);
      if (existing) return clone(existing);
      const item = createOutboxItem(input, now);
      outbox.set(item.id, clone(item));
      return item;
    },
    async getOutboxItem(id) {
      const item = outbox.get(id);
      return item ? clone(item) : null;
    },
    async listOutbox() {
      return clone([...outbox.values()].sort(byCreated));
    },
    async listDueOutbox(now) {
      return clone([...outbox.values()].filter((i) => isDue(i, now)).sort(byCreated));
    },
    async claimOutboxItem(id, now, leaseMs) {
      const item = outbox.get(id);
      if (!item || !isDue(item, now)) return null;
      return updateOutbox(id, { type: "claim", leaseMs }, now);
    },
    async markRetry(id, error, nextAttemptAt, now) {
      return updateOutbox(id, { type: "retry", error, nextAttemptAt }, now);
    },
    async markFailed(id, error, now) {
      return updateOutbox(id, { type: "fail", error }, now);
    },
    async markNeedsConfirmation(id, suggested, error, now) {
      return updateOutbox(id, { type: "needs_confirmation", suggested, error }, now);
    },
    async confirmReport(id, candidates, now) {
      return updateOutbox(id, { type: "confirm", candidates }, now);
    },
    async submitDraft(id, now) {
      return updateOutbox(id, { type: "submit" }, now);
    },
    async requeueReport(id, now) {
      return updateOutbox(id, { type: "requeue" }, now);
    },
    async commitReportSync(id, response, now) {
      const next = transition(outbox.get(id), id, { type: "ack", response }, now);
      outbox.set(id, clone(next));
      for (const e of response.events) events.set(e.id, clone(e));
      return clone(next);
    },
    async deleteOutboxItem(id) {
      const item = outbox.get(id);
      if (item?.state === "sending") throw new DbError("invalid_transition", "Cannot delete a report while it is sending");
      outbox.delete(id);
    },

    async mergeEvents(incoming) {
      for (const e of incoming) events.set(e.id, clone(e));
    },
    async listEvents(now) {
      return clone([...events.values()].filter((e) => isLive(e, now)).sort(byObserved));
    },
    async pruneEvents(now) {
      let removed = 0;
      for (const [id, e] of events) {
        if (!isLive(e, now)) {
          events.delete(id);
          removed += 1;
        }
      }
      return removed;
    },

    async getContingencies(tripId, revision) {
      const record = contingencies.get(`${tripId}|${revision}`);
      return record ? clone(record) : null;
    },
    async saveContingencies(record) {
      contingencies.set(`${record.tripId}|${record.revision}`, clone(record));
    },

    async getDeviceKey() {
      return deviceKey;
    },
    async saveDeviceKey(key) {
      deviceKey = key;
    },
    async putRelayEvents(incoming) {
      for (const e of incoming) relay.set(e.event.id, clone(e));
    },
    async listRelayEvents() {
      return clone([...relay.values()].sort((a, b) => byObserved(a.event, b.event)));
    },
    async deleteRelayEvents(ids) {
      for (const id of ids) relay.delete(id);
    },

    async getSetting(key) {
      return settings.has(key) ? clone(settings.get(key) as never) : undefined;
    },
    async setSetting(key, value) {
      settings.set(key, clone(value));
    },
    async deleteSetting(key) {
      settings.delete(key);
    },

    async clear() {
      for (const m of [trips, expenses, packs, assets, outbox, events, contingencies, relay, settings]) m.clear();
      deviceKey = null;
    },
  };
}
