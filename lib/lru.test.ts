import { describe, expect, it } from "vitest";

import { lru } from "@/lib/lru";

describe("lru", () => {
  it("keeps at most its limit, dropping the entry used longest ago", () => {
    const cache = lru<string, number>(2);
    cache.set("a", 1);
    cache.set("b", 2);
    // "a" is used, so "b" is now the oldest
    expect(cache.get("a")).toBe(1);
    cache.set("c", 3);
    expect(cache.size).toBe(2);
    expect(cache.get("b")).toBeUndefined();
    expect(cache.get("a")).toBe(1);
    expect(cache.get("c")).toBe(3);
  });

  // Setting a key again makes it the newest, so the other key goes first
  it("replaces a key without growing, as the newest", () => {
    const cache = lru<string, number>(2);
    cache.set("a", 1);
    cache.set("b", 2);
    cache.set("a", 3);
    expect(cache.size).toBe(2);
    cache.set("c", 4);
    expect(cache.get("b")).toBeUndefined();
    expect(cache.get("a")).toBe(3);
  });

  // A stored undefined is still an entry: reading it makes it the newest
  it("keeps a stored undefined apart from a missing key", () => {
    const cache = lru<string, number | undefined>(2);
    cache.set("a", undefined);
    cache.set("b", 1);
    expect(cache.get("a")).toBeUndefined();
    cache.set("c", 2);
    expect(cache.size).toBe(2);
    expect(cache.get("b")).toBeUndefined();
    expect(cache.get("c")).toBe(2);
  });

  it("refuses a limit that can't hold anything", () => {
    expect(() => lru(0)).toThrow("limit of 1 or more");
    expect(() => lru(1.5)).toThrow("limit of 1 or more");
  });
});
