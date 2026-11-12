import type { Api } from "@foxytail/sdk";

export const imageRefreshMs = 30 * 24 * 3600 * 1000;

export type CachedImage<T> = { value: T; refreshed_at: number };

export interface ImageStore {
  read(key: string): Promise<CachedImage<unknown> | null>;
  write(key: string, image: CachedImage<unknown>): Promise<void>;
  clear(): Promise<void>;
}

let store: ImageStore | null = null;

export function installImageStore(next: ImageStore | null) {
  store = next;
}

export function clearImageCache() {
  return store?.clear() ?? Promise.resolve();
}

export function imageCacheKey(api: Api, ...parts: string[]) {
  const identity = api.identity;
  if (!store || !identity || identity.unlocked) return null;
  return [api.origin, identity.profile_id, identity.permissions_version, ...parts].join("|");
}

export async function cachedImage<T>(
  key: string | null,
  valid: (value: unknown) => value is T,
  load: () => Promise<T>,
  now = Date.now(),
): Promise<T> {
  const active = key ? store : null;
  const cached = active ? await active.read(key!).catch(() => null) : null;
  const known = cached && valid(cached.value) ? (cached as CachedImage<T>) : null;
  if (known && now - known.refreshed_at < imageRefreshMs) return known.value;
  try {
    const value = await load();
    if (active && valid(value))
      await active.write(key!, { value, refreshed_at: now }).catch(() => undefined);
    return value;
  } catch (error) {
    if (known) return known.value;
    throw error;
  }
}
