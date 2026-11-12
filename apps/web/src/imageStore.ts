import type { CachedImage, ImageStore } from "@foxytail/features";

const DATABASE = "foxytail-images";
const STORE = "images";
const LIMIT = 3000;
const TRIM_EVERY = 100;

type Entry = CachedImage<unknown> & { key: string; used_at: number };

function request<T>(operation: IDBRequest<T>) {
  return new Promise<T>((resolve, reject) => {
    operation.onsuccess = () => resolve(operation.result);
    operation.onerror = () => reject(operation.error);
  });
}

export function indexedImageStore(): ImageStore | null {
  if (typeof indexedDB === "undefined") return null;
  let database: Promise<IDBDatabase> | null = null;
  let writes = 0;
  const open = () => {
    database ??= new Promise<IDBDatabase>((resolve, reject) => {
      const opening = indexedDB.open(DATABASE, 1);
      opening.onupgradeneeded = () => {
        const store = opening.result.createObjectStore(STORE, { keyPath: "key" });
        store.createIndex("used_at", "used_at");
      };
      opening.onsuccess = () => resolve(opening.result);
      opening.onerror = () => {
        database = null;
        reject(opening.error);
      };
    });
    return database;
  };
  const transaction = async (mode: IDBTransactionMode) =>
    (await open()).transaction(STORE, mode).objectStore(STORE);
  const trim = async () => {
    const store = await transaction("readwrite");
    let excess = (await request(store.count())) - LIMIT;
    if (excess <= 0) return;
    const cursor = store.index("used_at").openCursor();
    await new Promise<void>((resolve, reject) => {
      cursor.onerror = () => reject(cursor.error);
      cursor.onsuccess = () => {
        const current = cursor.result;
        if (!current || excess <= 0) return resolve();
        current.delete();
        excess--;
        current.continue();
      };
    });
  };
  return {
    async read(key) {
      const store = await transaction("readwrite");
      const entry = (await request(store.get(key))) as Entry | undefined;
      if (!entry) return null;
      store.put({ ...entry, used_at: Date.now() });
      return { value: entry.value, refreshed_at: entry.refreshed_at };
    },
    async write(key, image) {
      const store = await transaction("readwrite");
      await request(store.put({ key, ...image, used_at: Date.now() } satisfies Entry));
      writes++;
      if (writes % TRIM_EVERY === 0) await trim();
    },
    async clear() {
      await request((await transaction("readwrite")).clear());
    },
  };
}
