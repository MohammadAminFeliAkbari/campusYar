import "server-only";

const configuredTTL = Number(process.env.CACHE_TTL_MS ?? 10_000);
const DEFAULT_TTL_MS = Number.isFinite(configuredTTL) && configuredTTL >= 0 ? configuredTTL : 10_000;
const entries = new Map<string, { expiresAt: number; value: unknown }>();

export function readCache<T>(key: string): T | undefined {
  const entry = entries.get(key);
  if (!entry) return undefined;
  if (entry.expiresAt <= Date.now()) {
    entries.delete(key);
    return undefined;
  }
  return entry.value as T;
}

export function writeCache<T>(key: string, value: T, ttlMs = DEFAULT_TTL_MS) {
  entries.set(key, { expiresAt: Date.now() + Math.max(0, ttlMs), value });
}

export function invalidateCache(prefix?: string) {
  if (!prefix) return entries.clear();
  for (const key of entries.keys()) if (key.startsWith(prefix)) entries.delete(key);
}
