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
import { pageIdSchema } from "@/lib/document/schema";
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

// Hostile keys: any base-62 string the length the pattern allows
const anyKey = (random: Random) =>
  Array.from({ length: random.int(2, 5) }, () => random.pick([...BASE62])).join(
    ""
  );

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
    forEachSeed(RUNS, (random) => {
      const base = Array.from(
        { length: random.int(0, 30) },
        (_, index) => `e${index}`
      );
      const settled = assignPositions(new Map(), base);
      const inserted = [...base];
      inserted.splice(random.int(0, base.length), 0, "new");
      const afterInsert = assignPositions(settled, inserted);
      for (const id of base) {
        expect(afterInsert.get(id)).toBe(settled.get(id));
      }
      const remaining = base.filter(() => random.chance(0.7));
      const afterRemoval = assignPositions(settled, remaining);
      for (const id of remaining) {
        expect(afterRemoval.get(id)).toBe(settled.get(id));
      }
    });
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
  it("accepts only keys assignPositions can build on, beside and between", () => {
    forEachSeed(RUNS * 10, (random) => {
      const key = anyKey(random);
      if (!positionKey.safeParse(key).success) {
        return;
      }
      const previous = new Map([["stored", key]]);
      expect(
        () => assignPositions(previous, ["stored", "after"]),
        key
      ).not.toThrow();
      expect(
        () => assignPositions(previous, ["before", "stored"]),
        key
      ).not.toThrow();
    });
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

describe("comparePositioned", () => {
  // Pages are ordered in SQL (position, id COLLATE "C") and elements in JS;
  // both must agree or two editors see a different stacking order
  it('sorts like Postgres COLLATE "C", ties included', () => {
    forEachSeed(RUNS, (random) => {
      const pool = keyPool(random);
      const rows = Array.from({ length: random.int(0, 30) }, () => ({
        id: anyId(random),
        position: random.chance(0.3) ? anyKey(random) : random.pick(pool),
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

  // The page id schema takes any string of 1 to 64 characters. JS compares
  // UTF-16 code units, Postgres COLLATE "C" compares UTF-8 bytes, and the
  // two disagree once an id leaves the Basic Multilingual Plane. App ids
  // are ASCII, so only a hand-made request reaches this; tightening the id
  // schema is a separate change, not part of this slice.
  it.fails("orders any two valid page ids on one position the same in JS and SQL", () => {
    const high = { id: "\u{10000}", position: "a0" };
    const private_ = { id: "\uE000", position: "a0" };
    expect(pageIdSchema.safeParse(high.id).success).toBe(true);
    expect(pageIdSchema.safeParse(private_.id).success).toBe(true);
    expect(comparePositioned(high, private_)).toBe(byteOrder(high, private_));
  });
});
