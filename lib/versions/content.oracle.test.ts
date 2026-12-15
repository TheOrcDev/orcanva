// Plan 07 (find every hidden rule), slice 2: the rules a saved version's
// pages are rebuilt by, checked against seeded hostile versions: no page
// list (from before pages), rows on pages the version doesn't list, rows
// whose data names another id, rows a newer Orcanva wrote, and ties on
// z-order keys. The oracle sorts with plain byte order, not sortPages.
import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";
import { describe, expect, it } from "vitest";

import { createBoxElement } from "@/lib/document/factories";
import { DOCUMENT_VERSION } from "@/lib/document/schema";
import { forEachSeed } from "@/lib/testing/random";
import type { Random } from "@/lib/testing/random";
import { versionDocument } from "@/lib/versions/content";
import type { VersionContent } from "@/lib/versions/content";
import type { VersionElement, VersionPage } from "@/lib/versions/schema";

const RUNS = 300;
const SIZE = { height: 720, width: 1280 };

interface Keyed {
  id: string;
  position: string;
}

/** Postgres COLLATE "C" order: UTF-8 bytes, position then id. */
const byteOrder = (a: Keyed, b: Keyed): number =>
  Math.sign(
    Buffer.compare(Buffer.from(a.position), Buffer.from(b.position)) ||
      Buffer.compare(Buffer.from(a.id), Buffer.from(b.id))
  );

const keyPool = (random: Random): string[] => {
  const keys = generateNKeysBetween(null, null, 1);
  for (let step = random.int(0, 20); step > 0; step -= 1) {
    const at = random.int(0, keys.length);
    keys.splice(
      at,
      0,
      generateKeyBetween(keys[at - 1] ?? null, keys[at] ?? null)
    );
  }
  return keys;
};

type RowKind = "valid" | "other id" | "newer type" | "not an object";

const rowData = (random: Random, id: string, kind: RowKind): unknown => {
  if (kind === "valid") {
    return { ...createBoxElement("rect", SIZE), id };
  }
  if (kind === "other id") {
    return { ...createBoxElement("rect", SIZE), id: `${id}-other` };
  }
  if (kind === "newer type") {
    return { id, type: "hologram", x: random.int(0, 100) };
  }
  return random.pick([null, "text", 7, [id]]);
};

const version = (random: Random) => {
  const pool = keyPool(random);
  const pages: VersionPage[] | null = random.chance(0.2)
    ? null
    : Array.from({ length: random.int(1, 5) }, (_, index) => ({
        background: { color: "#123456", type: "solid" },
        id: `page-${index}`,
        position: random.pick(pool),
      }));
  const pageIds = (pages ?? []).map(({ id }) => id);
  const kinds = new Map<string, RowKind>();
  const elements: VersionElement[] = Array.from(
    { length: random.int(0, 15) },
    (_, index) => {
      const id = `e${index}`;
      const kind: RowKind = random.chance(0.7)
        ? "valid"
        : random.pick(["other id", "newer type", "not an object"] as const);
      kinds.set(id, kind);
      return {
        data: rowData(random, id, kind),
        id,
        pageId: random.pick([...pageIds, null, "page-gone"]),
        position: random.pick(pool),
      };
    }
  );
  const content: VersionContent = {
    assetIds: [],
    background: { color: "#654321", type: "solid" },
    docVersion: DOCUMENT_VERSION,
    elements,
    height: SIZE.height,
    pages,
    width: SIZE.width,
  };
  return { content, kinds };
};

describe("versionDocument", () => {
  it("shows each readable row once, on its page or else the first, and lists the rest", () => {
    const seen = { firstPage: 0, ownPage: 0, skipped: 0 };
    forEachSeed(RUNS, (random) => {
      const { content, kinds } = version(random);
      const built = versionDocument(content);

      // Pages: the version's, in byte order, or one page for an old version
      const pages = content.pages ? content.pages.toSorted(byteOrder) : null;
      expect(built.pages.map(({ id }) => id)).toEqual(
        pages ? pages.map(({ id }) => id) : [null]
      );
      const firstId = built.pages[0]?.id ?? null;
      const listed = new Set(built.pages.map(({ id }) => id));

      for (const row of content.elements) {
        const homes = built.pages.filter((page) =>
          page.document.elements.some(({ id }) => id === row.id)
        );
        const skipped = built.skipped.includes(row.id);
        if (kinds.get(row.id) === "valid") {
          const expected = listed.has(row.pageId) ? row.pageId : firstId;
          expect(
            homes.map(({ id }) => id),
            row.id
          ).toEqual([expected]);
          expect(skipped, row.id).toBe(false);
          expect(homes[0]?.positions[row.id]).toBe(row.position);
          if (row.pageId === expected) {
            seen.ownPage += 1;
          } else {
            seen.firstPage += 1;
          }
        } else {
          expect(homes, row.id).toEqual([]);
          expect(skipped, row.id).toBe(true);
          seen.skipped += 1;
        }
      }

      // Each page draws its rows in z-order, and keys only for those rows
      for (const page of built.pages) {
        const rows = page.document.elements.map(({ id }) => ({
          id,
          position: page.positions[id] ?? "",
        }));
        expect(rows).toEqual(rows.toSorted(byteOrder));
        expect(Object.keys(page.positions).toSorted()).toEqual(
          rows.map(({ id }) => id).toSorted()
        );
      }
    });
    // Every case turned up
    expect(seen.ownPage).toBeGreaterThan(RUNS);
    expect(seen.firstPage).toBeGreaterThan(RUNS / 2);
    expect(seen.skipped).toBeGreaterThan(RUNS / 2);
  });
});
