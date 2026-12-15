import { describe, expect, it } from "vitest";

import { linkedSets } from "@/lib/editor/linked-sets";

// The plain way: walk each item's links breadth first. Slow, but easy to
// trust, so the union-find is checked against it.
const reference = <T>(
  items: readonly T[],
  linked: (item: T, other: T) => boolean
): T[][] => {
  const setOf = new Map<number, number>();
  const sets: number[][] = [];
  for (const start of items.keys()) {
    if (setOf.has(start)) {
      continue;
    }
    const set = [start];
    setOf.set(start, sets.length);
    // Grows as it goes: the iterator reaches what's pushed meanwhile
    for (const current of set) {
      for (const [other, candidate] of items.entries()) {
        const item = items[current] as T;
        if (
          !setOf.has(other) &&
          (linked(item, candidate) || linked(candidate, item))
        ) {
          setOf.set(other, sets.length);
          set.push(other);
        }
      }
    }
    sets.push(set);
  }
  return sets.map((set) =>
    set.toSorted((a, b) => a - b).map((index) => items[index] as T)
  );
};

// A small seeded generator, so a failure can be replayed
const random = (seed: number) => {
  let state = seed;
  return () => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return state / 2_147_483_648;
  };
};

const ITEMS = 1000;
// A chain should cost about what a star does (both are one comparison per
// pair). Here the fixed grouping takes 0.8 to 1.4 times as long on the
// chain (1.0 under coverage), and main's 25 to 32 times: its lookups walk
// the chain for every pair.
const MOST_CHAIN_OVER_STAR = 6;
const ROUNDS = 3;

// Every item linked to the first: one level deep, whatever the order
const star = (_: number, other: number) => other === 0;
// Each item linked to the next: the shape that made chains long
const chain = (item: number, other: number) => other === item + 1;

const timed = (work: () => unknown): number => {
  const start = performance.now();
  work();
  return performance.now() - start;
};

describe("linkedSets", () => {
  it("keeps sets in the order of their first item, and items in order", () => {
    const sets = linkedSets(
      ["a1", "b1", "a2", "c1", "b2", "a3"],
      (item, other) => item[0] === other[0]
    );

    expect(sets).toEqual([["a1", "a2", "a3"], ["b1", "b2"], ["c1"]]);
  });

  it("joins through items in between, whichever way a link points", () => {
    // 0 links to 3 and 3 links to 1 only one way round
    const links = new Set(["0-3", "3-1", "4-2"]);
    const sets = linkedSets([0, 1, 2, 3, 4], (item, other) =>
      links.has(`${item}-${other}`)
    );

    expect(sets).toEqual([
      [0, 1, 3],
      [2, 4],
    ]);
  });

  it("finds the same sets as a breadth-first search", () => {
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const roll = random(seed);
      const count = 40 + Math.floor(roll() * 60);
      const chance = roll() * 0.08;
      const links = new Set<string>();
      for (let item = 0; item < count; item += 1) {
        for (let other = 0; other < count; other += 1) {
          if (roll() < chance) {
            links.add(`${item}-${other}`);
          }
        }
      }
      const items = Array.from({ length: count }, (_, index) => index);
      const linked = (item: number, other: number) =>
        links.has(`${item}-${other}`);

      expect(linkedSets(items, linked)).toEqual(reference(items, linked));
    }
  });

  it("groups a long chain about as fast as a star of the same size", () => {
    const items = Array.from({ length: ITEMS }, (_, index) => index);

    expect(linkedSets(items, chain)).toEqual([items]);
    expect(linkedSets(items, star)).toEqual([items]);
    // Timed against each other, so a slow machine or coverage slows both.
    // Taking turns, and keeping each one's quickest run, means a pause hits
    // one run of one shape, not every run of it.
    let quickestChain = Number.POSITIVE_INFINITY;
    let quickestStar = Number.POSITIVE_INFINITY;
    for (let round = 0; round < ROUNDS; round += 1) {
      quickestChain = Math.min(
        quickestChain,
        timed(() => linkedSets(items, chain))
      );
      quickestStar = Math.min(
        quickestStar,
        timed(() => linkedSets(items, star))
      );
    }
    expect(quickestChain / quickestStar).toBeLessThan(MOST_CHAIN_OVER_STAR);
  });
});
