/**
 * Region pack download (AGENTS.md §12, PLAN.md §8). Flow:
 *   fetch pack.json → validatePack → fetch every `pack.assets[]` into an in-memory staging area →
 *   check byte size + SHA-256 (WebCrypto) → validate geometry against the pack → ONE `db.commitPack`.
 * Any failure (network, HTTP status, abort, size/hash mismatch, invalid data) returns a typed failure
 * before anything is written, so an interrupted or corrupt download never marks a pack ready and the
 * previously committed pack stays usable.
 *
 * The default source is the static file `/packs/<region>/pack.json`, which exists in the web build and
 * inside the APK. Pass `baseUrl` for a remote origin.
 */
import { EdgeGeometrySchema, findGeometryIssues, validatePack, type EdgeGeometry } from "@/domain/pack";
import type { RegionPack } from "@/domain/types";
import type { PackAssetData, SaparDb, StoredPack } from "./db";

export type PackProgress = {
  phase: "manifest" | "assets" | "verifying" | "committing" | "done";
  /** Bytes received so far (manifest + assets). */
  loadedBytes: number;
  /** Expected total when known (sum of pack.assets[].bytes + manifest), else null. */
  totalBytes: number | null;
  /** Asset currently downloading. */
  url?: string;
};

export type PackFailureCode =
  | "network"
  | "http"
  | "aborted"
  | "invalid_pack"
  | "size_mismatch"
  | "hash_mismatch"
  | "invalid_geometry"
  | "storage";

export type PackDownloadResult =
  | { ok: true; pack: StoredPack; updated: boolean }
  | { ok: false; code: PackFailureCode; message: string; details?: unknown };

export type DownloadPackOptions = {
  db: SaparDb;
  /** Origin to download from (APK → remote). Default: same origin (relative URLs). */
  baseUrl?: string;
  /** Manifest path. Default `/packs/<regionId>/pack.json`. */
  manifestPath?: string;
  /** Re-download even if the same version is already ready. */
  force?: boolean;
  onProgress?: (progress: PackProgress) => void;
  signal?: AbortSignal;
  fetch?: typeof fetch;
  now?: () => Date;
};

class PackError extends Error {
  constructor(
    readonly code: PackFailureCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

export function packManifestPath(regionId: string): string {
  return `/packs/${encodeURIComponent(regionId)}/pack.json`;
}

function resolve(url: string, baseUrl: string | undefined): string {
  return baseUrl ? new URL(url, baseUrl).toString() : url;
}

export async function sha256Hex(data: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function fetchBytes(
  url: string,
  fetchImpl: typeof fetch,
  signal: AbortSignal | undefined,
  onChunk: (bytes: number) => void,
): Promise<ArrayBuffer> {
  let response: Response;
  try {
    response = await fetchImpl(url, { signal, cache: "no-store" });
  } catch (error) {
    if (signal?.aborted) throw new PackError("aborted", "Загрузка отменена");
    throw new PackError("network", `Не удалось скачать ${url}`, error instanceof Error ? error.message : undefined);
  }
  if (!response.ok) throw new PackError("http", `HTTP ${response.status} для ${url}`, { status: response.status });
  try {
    if (!response.body) {
      const buffer = await response.arrayBuffer();
      onChunk(buffer.byteLength);
      return buffer;
    }
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
      total += value.byteLength;
      onChunk(value.byteLength);
    }
    const out = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      out.set(c, offset);
      offset += c.byteLength;
    }
    return out.buffer;
  } catch (error) {
    if (signal?.aborted) throw new PackError("aborted", "Загрузка отменена");
    throw new PackError("network", `Обрыв при загрузке ${url}`, error instanceof Error ? error.message : undefined);
  }
}

/** Downloads, verifies and atomically commits a region pack. Never throws for expected failures. */
export async function downloadPack(regionId: string, options: DownloadPackOptions): Promise<PackDownloadResult> {
  const fetchImpl = options.fetch ?? globalThis.fetch.bind(globalThis);
  const now = options.now ?? (() => new Date());
  const manifestUrl = resolve(options.manifestPath ?? packManifestPath(regionId), options.baseUrl);
  let loaded = 0;
  let total: number | null = null;
  const report = (phase: PackProgress["phase"], url?: string) =>
    options.onProgress?.({ phase, loadedBytes: loaded, totalBytes: total, url });
  const checkAbort = () => {
    if (options.signal?.aborted) throw new PackError("aborted", "Загрузка отменена");
  };

  try {
    report("manifest", manifestUrl);
    const manifestBytes = await fetchBytes(manifestUrl, fetchImpl, options.signal, (n) => (loaded += n));
    let raw: unknown;
    try {
      raw = JSON.parse(new TextDecoder().decode(manifestBytes));
    } catch {
      throw new PackError("invalid_pack", "pack.json не является JSON");
    }
    const validation = validatePack(raw);
    if (!validation.ok) throw new PackError("invalid_pack", "Пакет не прошёл проверку", validation.issues.slice(0, 20));
    const pack = validation.pack;
    if (pack.regionId !== regionId) throw new PackError("invalid_pack", `Ожидался регион ${regionId}, получен ${pack.regionId}`);

    const current = await options.db.getPack(regionId);
    if (!options.force && current && current.version === pack.version) {
      report("done");
      return { ok: true, pack: current, updated: false };
    }

    total = manifestBytes.byteLength + pack.assets.reduce((sum, a) => sum + a.bytes, 0);
    const staged: PackAssetData[] = [];
    for (const asset of pack.assets) {
      checkAbort();
      report("assets", asset.url);
      const data = await fetchBytes(resolve(asset.url, options.baseUrl), fetchImpl, options.signal, (n) => {
        loaded += n;
        report("assets", asset.url);
      });
      if (data.byteLength !== asset.bytes) {
        throw new PackError("size_mismatch", `Размер ${asset.url}: ${data.byteLength} вместо ${asset.bytes}`);
      }
      report("verifying", asset.url);
      const hash = await sha256Hex(data);
      if (hash !== asset.sha256) throw new PackError("hash_mismatch", `SHA-256 не совпал для ${asset.url}`);
      staged.push({ url: asset.url, sha256: asset.sha256, data });
    }

    if (pack.geometryAssetUrl !== null) {
      const geometry = staged.find((a) => a.url === pack.geometryAssetUrl);
      let parsed: unknown;
      try {
        parsed = JSON.parse(new TextDecoder().decode(geometry!.data));
      } catch {
        throw new PackError("invalid_geometry", "Геометрия дорог не является JSON");
      }
      const issues = findGeometryIssues(pack, parsed);
      if (issues.length > 0) throw new PackError("invalid_geometry", "Геометрия дорог не прошла проверку", issues.slice(0, 20));
    }

    checkAbort();
    report("committing");
    const stored: StoredPack = {
      regionId,
      version: pack.version,
      pack,
      readyAt: now().toISOString(),
      bytes: manifestBytes.byteLength + staged.reduce((s, a) => s + a.data.byteLength, 0),
      sourceUrl: manifestUrl,
    };
    try {
      await options.db.commitPack(stored, staged);
    } catch (error) {
      throw new PackError("storage", "Не удалось сохранить пакет (мало места?)", error instanceof Error ? error.message : undefined);
    }
    report("done");
    return { ok: true, pack: stored, updated: true };
  } catch (error) {
    if (error instanceof PackError) return { ok: false, code: error.code, message: error.message, details: error.details };
    throw error;
  }
}

/** The ready pack's data, or null if none is downloaded. */
export async function loadPack(db: SaparDb, regionId: string): Promise<RegionPack | null> {
  return (await db.getPack(regionId))?.pack ?? null;
}

/** Edge geometry (GeoJSON FeatureCollection keyed by Edge.geometryId) of the ready pack, for the map. */
export async function loadPackGeometry(db: SaparDb, regionId: string): Promise<EdgeGeometry | null> {
  const stored = await db.getPack(regionId);
  if (!stored?.pack.geometryAssetUrl) return null;
  const data = await db.getPackAsset(regionId, stored.pack.geometryAssetUrl);
  if (!data) return null;
  const parsed = EdgeGeometrySchema.safeParse(JSON.parse(new TextDecoder().decode(data)));
  return parsed.success ? parsed.data : null;
}

export type StorageInfo = { usageBytes: number | null; quotaBytes: number | null; persisted: boolean | null };

/** Best-effort storage numbers (not all browsers support them). */
export async function storageInfo(): Promise<StorageInfo> {
  const storage = typeof navigator === "undefined" ? undefined : navigator.storage;
  const estimate = storage?.estimate ? await storage.estimate().catch(() => null) : null;
  const persisted = storage?.persisted ? await storage.persisted().catch(() => null) : null;
  return { usageBytes: estimate?.usage ?? null, quotaBytes: estimate?.quota ?? null, persisted };
}

/** Asks the browser not to evict our data. Best-effort; returns whether it was granted. */
export async function requestPersistentStorage(): Promise<boolean> {
  const storage = typeof navigator === "undefined" ? undefined : navigator.storage;
  if (!storage?.persist) return false;
  return storage.persist().catch(() => false);
}
