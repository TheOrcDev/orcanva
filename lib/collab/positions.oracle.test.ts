// Plan 07 (find every hidden rule): the rules z-order keys live by, each
// checked against hostile, seeded random inputs. The oracles are written
// independently of the code under test: a brute-force longest increasing
// subsequence, plain string order and the server's own input schema.
import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";
import { describe, expect, it } from "vitest";

import {
  assignPositions,
  comparePositioned,
  isOrderKey,
} from "@/lib/collab/positions";
import type { Positioned } from "@/lib/collab/positions";
import { positionKey } from "@/lib/document/element-input";
import { newPageIdSchema, pageIdSchema } from "@/lib/document/schema";
import { forEachSeed } from "@/lib/testing/random";
import type { Random } from "@/lib/testing/random";

const RUNS = 300;
const BASE62 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/** Valid keys built the way editors build them: inserts at random spots. */
const keyPool = (random: Random): string[] => {
  const keys = generateNKeysBetween(null, null, random.int(1, 4));
  const inserts = random.int(0, 60);
  for (let step = 0; step < inserts; step += 1) {
    const at = random.int(0, keys.length);
    keys.splice(
      at,
      0,
      generateKeyBetween(keys[at - 1] ?? null, keys[at] ?? null)
    );
  }
  return keys;
};

/**
 * Hostile input: old keys in any order relative to the new order, ties
 * (two ids on one key, as concurrent inserts make), ids with no key yet,
 * and ids that are no longer in the order.
 */
const scenario = (random: Random) => {
  const pool = keyPool(random);
  const ids = Array.from(
    { length: random.int(0, 40) },
    (_, index) => `e${index}`
  );
  const previous = new Map<string, string>();
  for (const id of ids) {
    if (random.chance(0.8)) {
      const tie = previous.size > 0 && random.chance(0.15);
      previous.set(
        id,
        tie ? random.pick([...previous.values()]) : random.pick(pool)
      );
    }
  }
  const order = random.shuffle(ids.filter(() => random.chance(0.85)));
  return { order, previous };
};

// The characters a key can start with: letters
const HEADS = [...BASE62].slice(10);

// Characters fractional-indexing doesn't use, which it reads as "0"
const NOT_BASE62 = "~! -.\u00E9";

const randomString = (random: Random, alphabet: string, length: number) =>
  Array.from({ length }, () => random.pick([...alphabet])).join("");

// How long the integer part is for a head character: a-z give 2 to 27,
// Z-A give 2 to 27 as well (fractional-indexing's own rule, restated)
const LOWER = "abcdefghijklmnopqrstuvwxyz";
const UPPER_DOWN = "ZYXWVUTSRQPONMLKJIHGFEDCBA";
const integerLength = (head: string): number =>
  (head >= "a" ? LOWER.indexOf(head) : UPPER_DOWN.indexOf(head)) + 2;

// Keys at the edges: the smallest integer (which can't be built on), the
// largest, and the longest the server allows
const BOUNDARY_KEYS = [
  `A${"0".repeat(26)}`,
  `A${"0".repeat(26)}1`,
  `z${"z".repeat(26)}`,
  `z${"z".repeat(26)}V`,
  "Z0",
  "Zz",
  "a0",
  "a0V",
  `a0${"V".repeat(197)}1`,
  `a0${"V".repeat(198)}1`,
];

// Hostile keys, each shape the server might be sent
const hostileKey = (random: Random): string => {
  const shape = random.int(0, 4);
  if (shape === 0) {
    // Any base-62 string up to 30 characters
    return randomString(random, BASE62, random.int(2, 30));
  }
  if (shape === 1) {
    // A well-formed integer part, then a fraction that may end in "0"
    const head = random.pick(HEADS);
    const digits = randomString(random, BASE62, integerLength(head) - 1);
    const fraction = randomString(random, BASE62, random.int(0, 4));
    return `${head}${digits}${fraction}${random.chance(0.3) ? "0" : ""}`;
  }
  if (shape === 2) {
    // A key the editor made, then damaged
    const key = random.pick(keyPool(random));
    const cut = random.int(1, key.length);
    return random.pick([
      `${key}0`,
      key.slice(0, cut),
      `${key.slice(0, cut)}${random.pick([...BASE62])}${key.slice(cut)}`,
      `${random.pick([...BASE62])}${key.slice(1)}`,
    ]);
  }
  if (shape === 3) {
    return random.pick(BOUNDARY_KEYS);
  }
  return randomString(random, NOT_BASE62 + BASE62, random.int(1, 8));
};

/** Builds after, before and (given a larger key) between `key`. */
const buildAround = (key: string, larger?: string) => {
  const previous = new Map([["stored", key]]);
  const after = assignPositions(previous, ["stored", "after"]).get("after");
  const before = assignPositions(previous, ["before", "stored"]).get("before");
  expect((after ?? "") > key, `after ${key}: ${after}`).toBe(true);
  expect((before ?? "") < key, `before ${key}: ${before}`).toBe(true);
  if (larger === undefined) {
    return;
  }
  previous.set("larger", larger);
  const middle = assignPositions(previous, ["stored", "middle", "larger"]).get(
    "middle"
  );
  expect(
    (middle ?? "") > key && (middle ?? "") < larger,
    `between ${key} and ${larger}: ${middle}`
  ).toBe(true);
};

// Page id characters to attack with: the id alphabet, then characters
// outside it, in and beyond the Basic Multilingual Plane
const PAGE_ID_CHARACTERS = `${BASE62}-_ ./\u00E9\uE000\uFFFF\u{10000}\u{1F600}`;

// Ids the app makes: letters, digits, "-" and "_"
const ID_CHARACTERS = `${BASE62}-_`;
const anyId = (random: Random) =>
  Array.from({ length: random.int(1, 12) }, () =>
    random.pick([...ID_CHARACTERS])
  ).join("");

/** Postgres `COLLATE "C"` order: plain UTF-8 bytes, position then id. */
const byteOrder = (a: Positioned, b: Positioned): number =>
  Math.sign(
    Buffer.compare(Buffer.from(a.position), Buffer.from(b.position)) ||
      Buffer.compare(Buffer.from(a.id), Buffer.from(b.id))
  );

/** O(n²) longest strictly increasing subsequence, independent of the code. */
const longestIncreasingLength = (keys: string[]): number => {
  const best = keys.map(() => 1);
  for (const [index, key] of keys.entries()) {
    for (let before = 0; before < index; before += 1) {
      if ((keys[before] ?? "") < key) {
        best[index] = Math.max(best[index] ?? 1, (best[before] ?? 0) + 1);
      }
    }
  }
  return Math.max(0, ...best);
};

describe("assignPositions", () => {
  it("gives exactly the ids in the order a key", () => {
    forEachSeed(RUNS, (random) => {
      const { order, previous } = scenario(random);
      const result = assignPositions(previous, order);
      expect([...result.keys()].toSorted()).toEqual(order.toSorted());
    });
  });

  it("gives keys that sort, with comparePositioned, in exactly the order asked for", () => {
    forEachSeed(RUNS, (random) => {
      const { order, previous } = scenario(random);
      const result = assignPositions(previous, order);
      const keys = order.map((id) => result.get(id) ?? "");
      for (const [index, key] of keys.entries()) {
        if (index > 0) {
          expect((keys[index - 1] ?? "") < key).toBe(true);
        }
      }
      const sorted = order
        .map((id) => ({ id, position: result.get(id) ?? "" }))
        .toSorted(comparePositioned)
        .map(({ id }) => id);
      expect(sorted).toEqual(order);
    });
  });

  it("keeps as many old keys as any order-preserving choice could", () => {
    forEachSeed(RUNS, (random) => {
      const { order, previous } = scenario(random);
      const result = assignPositions(previous, order);
      const oldKeys = order
        .map((id) => previous.get(id))
        .filter((key): key is string => key !== undefined);
      const kept = order.filter(
        (id) => previous.has(id) && previous.get(id) === result.get(id)
      ).length;
      expect(kept).toBe(longestIncreasingLength(oldKeys));
    });
  });

  it("changes nothing when run again on its own result", () => {
    forEachSeed(RUNS, (random) => {
      const { order, previous } = scenario(random);
      const result = assignPositions(previous, order);
      expect(assignPositions(result, order)).toEqual(result);
    });
  });

  it("rewrites only the inserted id, and nothing on a removal", () => {
    let checked = 0;
    forEachSeed(RUNS, (random) => {
      const base = Array.from(
        { length: random.int(1, 30) },
        (_, index) => `e${index}`
      );
      const settled = assignPositions(new Map(), base);
      const inserted = [...base];
      inserted.splice(random.int(0, base.length), 0, "new");
      const afterInsert = assignPositions(settled, inserted);
      for (const id of base) {
        expect(afterInsert.get(id), id).toBe(settled.get(id));
        checked += 1;
      }
      const remaining = base.filter(() => random.chance(0.7));
      const afterRemoval = assignPositions(settled, remaining);
      for (const id of remaining) {
        expect(afterRemoval.get(id), id).toBe(settled.get(id));
        checked += 1;
      }
    });
    // About 300 seeds x 15 ids x 1.7; the first version of this test,
    // with an unmixed seed, checked none
    expect(checked).toBeGreaterThan(RUNS * 10);
  });

  it("only makes keys the server accepts and can build on", () => {
    forEachSeed(RUNS, (random) => {
      const { order, previous } = scenario(random);
      for (const key of assignPositions(previous, order).values()) {
        expect(isOrderKey(key), key).toBe(true);
        expect(positionKey.safeParse(key).success, key).toBe(true);
      }
    });
  });
});

describe("the server's position check", () => {
  it("accepts only keys the editor can build on: after, before and between", () => {
    const seen = { accepted: 0, between: 0, long: 0, rejected: 0 };
    forEachSeed(RUNS * 10, (random) => {
      const [low, high] = [hostileKey(random), hostileKey(random)].toSorted();
      const accepted = [low, high].filter(
        (key): key is string =>
          key !== undefined && positionKey.safeParse(key).success
      );
      seen.accepted += accepted.length;
      seen.rejected += 2 - accepted.length;
      seen.long += accepted.filter((key) => key.length > 3).length;
      for (const key of accepted) {
        buildAround(key);
      }
      const bothAccepted = accepted.length === 2;
      if (
        bothAccepted &&
        low !== undefined &&
        high !== undefined &&
        low < high
      ) {
        buildAround(low, high);
        seen.between += 1;
      }
    });
    // Every kind of key turned up, so the rule was really exercised
    expect(seen.accepted).toBeGreaterThan(RUNS * 4);
    expect(seen.rejected).toBeGreaterThan(RUNS * 4);
    expect(seen.long).toBeGreaterThan(RUNS);
    expect(seen.between).toBeGreaterThan(RUNS);
  });

  it("rejects the boundary keys it should, and only those", () => {
    const accepted = new Set(
      BOUNDARY_KEYS.filter((key) => positionKey.safeParse(key).success)
    );
    expect(BOUNDARY_KEYS.filter((key) => !accepted.has(key))).toEqual([
      `A${"0".repeat(26)}`,
      `a0${"V".repeat(198)}1`,
    ]);
  });

  // The smallest key that broke the rule above before positionKey checked
  // isOrderKey: two characters, so the shortest the pattern allows, and
  // "b" means a three-character integer part
  it("rejects b0, the smallest key the pattern let through", () => {
    expect(positionKey.safeParse("b0").success).toBe(false);
    expect(() =>
      assignPositions(new Map([["stored", "b0"]]), ["stored", "after"])
    ).toThrow("invalid order key");
  });
});

describe("isOrderKey", () => {
  // fractional-indexing reads a character outside its digits as "0", so a
  // key like "a~" passed and the key built after it sorted before it
  it("accepts only base-62 keys that the editor's next key sorts after", () => {
    forEachSeed(RUNS * 10, (random) => {
      const key = randomString(random, NOT_BASE62 + BASE62, random.int(1, 6));
      if (isOrderKey(key)) {
        expect(key, key).toMatch(/^[0-9A-Za-z]+$/u);
        expect(generateKeyBetween(key, null) > key, key).toBe(true);
      }
    });
    expect(isOrderKey("a~")).toBe(false);
    expect(isOrderKey("a1")).toBe(true);
  });
});

describe("comparePositioned", () => {
  // Pages are ordered in SQL (position, id COLLATE "C") and elements in JS;
  // both must agree or two editors see a different stacking order
  it('sorts like Postgres COLLATE "C", ties included', () => {
    forEachSeed(RUNS, (random) => {
      const pool = keyPool(random);
      const rows = Array.from({ length: random.int(0, 30) }, () => ({
        id: anyId(random),
        position: random.chance(0.3) ? hostileKey(random) : random.pick(pool),
      }));
      for (const a of rows) {
        for (const b of rows) {
          expect(comparePositioned(a, b), `${a.id} ${b.id}`).toBe(
            byteOrder(a, b)
          );
        }
      }
    });
  });
});

describe("known broken rules (plan 07 ledger)", () => {
  // Every key the editor makes must pass the server's 200-character limit.
  // Moving two neighbouring layers past each other halves the gap between
  // the same keys every time, so the keys grow by about one character per
  // six moves. After 1,189 moves one is longer than 200 characters, and the
  // server rejects saves for that element. Fixing it (a higher limit, or
  // rebalancing keys) is the owner's call; this flips to failing when fixed.
  it.fails("keeps keys under the server's limit however often two layers swap", () => {
    let order = ["a", "x", "y", "b"];
    let positions = assignPositions(new Map(), order);
    for (let move = 0; move < 1189; move += 1) {
      order = order[1] === "x" ? ["a", "y", "x", "b"] : ["a", "x", "y", "b"];
      positions = assignPositions(positions, order);
    }
    for (const key of positions.values()) {
      expect(
        positionKey.safeParse(key).success,
        `${key.length} characters`
      ).toBe(true);
    }
  });
});

describe("page ids, JS order against SQL order", () => {
  // JS compares UTF-16 code units, Postgres COLLATE "C" compares UTF-8
  // bytes, and the two disagree once an id leaves the Basic Multilingual
  // Plane. The smallest pair: "\u{10000}" and "\uE000" on one position.
  it("sorts any two ids a new page may have the same in JS and SQL", () => {
    let accepted = 0;
    forEachSeed(RUNS, (random) => {
      const ids = Array.from({ length: random.int(2, 12) }, () =>
        randomString(random, PAGE_ID_CHARACTERS, random.int(1, 6))
      ).filter((id) => newPageIdSchema.safeParse(id).success);
      accepted += ids.length;
      const rows = ids.map((id) => ({ id, position: "a0" }));
      for (const a of rows) {
        for (const b of rows) {
          expect(comparePositioned(a, b), `${a.id} ${b.id}`).toBe(
            byteOrder(a, b)
          );
        }
      }
    });
    expect(accepted).toBeGreaterThan(RUNS);
  });

  it("refuses the smallest pair JS and SQL disagree on, for a new page only", () => {
    const high = { id: "\u{10000}", position: "a0" };
    const private_ = { id: "\uE000", position: "a0" };
    expect(comparePositioned(high, private_)).not.toBe(
      byteOrder(high, private_)
    );
    expect(newPageIdSchema.safeParse(high.id).success).toBe(false);
    expect(newPageIdSchema.safeParse(private_.id).success).toBe(false);
    // A page already stored under such an id can still be named
    expect(pageIdSchema.safeParse(high.id).success).toBe(true);
  });

  it("takes every id the app makes for a page", () => {
    expect(
      newPageIdSchema.safeParse("6d3f1d2a-7c1e-4a8e-9a37-0b8f6f1c2d3e").success
    ).toBe(true);
    expect(newPageIdSchema.safeParse(crypto.randomUUID()).success).toBe(true);
    expect(newPageIdSchema.safeParse("").success).toBe(false);
    expect(newPageIdSchema.safeParse("a".repeat(65)).success).toBe(false);
  });
});
