import { describe, expect, it } from "vitest";

import { forEachSeed, seededRandom } from "@/lib/testing/random";

const SEEDS = 300;
const BUCKETS = 10;

const firstDraws = (draw: (seed: number) => number): number[] =>
  Array.from({ length: SEEDS }, (_, index) => draw(index + 1));

describe("seededRandom", () => {
  it("is the same for the same seed", () => {
    const a = seededRandom(7);
    const b = seededRandom(7);
    for (let step = 0; step < 50; step += 1) {
      expect(a.next()).toBe(b.next());
    }
  });

  // Property tests start a fresh generator per seed, so the first draw is
  // the one that sizes their inputs: it must spread over [0, 1) across the
  // seeds forEachSeed uses, not sit near 0
  it("spreads the first draw over [0, 1) across seeds 1 to 300", () => {
    const counts = Array.from({ length: BUCKETS }, () => 0);
    for (const value of firstDraws((seed) => seededRandom(seed).next())) {
      expect(value).toBeGreaterThanOrEqual(0);
      expect(value).toBeLessThan(1);
      const bucket = Math.floor(value * BUCKETS);
      counts[bucket] = (counts[bucket] ?? 0) + 1;
    }
    // 30 expected per bucket; 10 is far outside chance
    for (const count of counts) {
      expect(count).toBeGreaterThanOrEqual(10);
    }
  });

  it("gives every value of a small first int() across seeds", () => {
    const sizes = new Set(firstDraws((seed) => seededRandom(seed).int(2, 5)));
    expect([...sizes].toSorted()).toEqual([2, 3, 4, 5]);
    const empty = firstDraws((seed) => seededRandom(seed).int(0, 30)).filter(
      (size) => size === 0
    );
    // 1 in 31 expected (about 10)
    expect(empty.length).toBeLessThan(30);
  });

  it("names the seed that failed", () => {
    expect(() =>
      forEachSeed(5, (_, seed) => {
        if (seed === 3) {
          throw new Error("boom");
        }
      })
    ).toThrow("Failed with seed 3");
  });
});
