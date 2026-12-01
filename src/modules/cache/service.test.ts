import { beforeEach, describe, expect, it, vi } from "vitest";
import { invalidateCache, readCache, writeCache } from "./service";

describe("replaceable in-memory cache", () => {
  beforeEach(() => { vi.useRealTimers(); invalidateCache(); });

  it("returns hits until its TTL expires and then misses", () => {
    vi.useFakeTimers(); writeCache("requests:1", { items: [1] }, 10_000);
    expect(readCache("requests:1")).toEqual({ items: [1] });
    vi.advanceTimersByTime(10_001);
    expect(readCache("requests:1")).toBeUndefined();
  });

  it("invalidates only matching prefixes or all entries", () => {
    writeCache("requests:reporter-1", 1); writeCache("statistics:overview", 2);
    invalidateCache("requests:");
    expect(readCache("requests:reporter-1")).toBeUndefined();
    expect(readCache("statistics:overview")).toBe(2);
    invalidateCache();
    expect(readCache("statistics:overview")).toBeUndefined();
  });
});
