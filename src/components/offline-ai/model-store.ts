/**
 * Where the downloaded model lives on the device, file by file, keyed by the address it came from. The
 * browser's Cache Storage where there is one; IndexedDB otherwise (the iPhone app's WebView may have no
 * Cache Storage on its own scheme). transformers.js reads from it with the Web Cache API's `match`/`put`.
 */
export type FileStore = {
  match(url: string): Promise<Response | undefined>;
  put(url: string, response: Response): Promise<void>;
  delete(url: string): Promise<boolean>;
};

const NAME = "sapar-model-v1";

/** "https://a//b" and "https://a/b" are the same file: transformers.js joins paths its own way. */
export function storeKey(url: string): string {
  return url.replace(/([^:]\/)\/+/g, "$1");
}

export async function openModelStore(): Promise<FileStore | null> {
  if (typeof caches !== "undefined") {
    try {
      return cacheStore(await caches.open(NAME));
    } catch {
      // Present but refused (an insecure scheme): IndexedDB below.
    }
  }
  if (typeof indexedDB !== "undefined") {
    try {
      return idbStore(await openDatabase());
    } catch {
      return null;
    }
  }
  return null;
}

function cacheStore(cache: Cache): FileStore {
  return {
    match: (url) => cache.match(storeKey(url)),
    put: (url, response) => cache.put(storeKey(url), response),
    delete: (url) => cache.delete(storeKey(url)),
  };
}

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore("files");
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function idbStore(db: IDBDatabase): FileStore {
  const run = <T>(mode: IDBTransactionMode, work: (files: IDBObjectStore) => IDBRequest<T>) =>
    new Promise<T>((resolve, reject) => {
      const request = work(db.transaction("files", mode).objectStore("files"));
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  return {
    async match(url) {
      const blob = await run<Blob | undefined>("readonly", (files) => files.get(storeKey(url)));
      return blob ? new Response(blob, { headers: { "content-length": String(blob.size) } }) : undefined;
    },
    async put(url, response) {
      const blob = await response.blob();
      await run("readwrite", (files) => files.put(blob, storeKey(url)));
    },
    async delete(url) {
      await run("readwrite", (files) => files.delete(storeKey(url)));
      return true;
    },
  };
}
