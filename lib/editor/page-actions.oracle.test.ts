// Plan 07 (find every hidden rule), slice 2: the rules the page strip's
// actions live by, checked against seeded hostile page lists: 1 to 8
// pages, ties on z-order keys (as concurrent adds make), grouped elements.
// The oracle is the page order the change set leaves behind, worked out
// independently with sortPages, not the code's own bookkeeping.
import { generateKeyBetween, generateNKeysBetween } from "fractional-indexing";
import { describe, expect, it } from "vitest";

import type { ChangeSet, PageView } from "@/lib/collab/changeset";
import { positionKey } from "@/lib/document/element-input";
import { createBoxElement, createDocument } from "@/lib/document/factories";
import { sortPages } from "@/lib/document/pages";
import type { Background, DesignElement } from "@/lib/document/schema";
import {
  addPageChanges,
  deletePageChanges,
  duplicatePageChanges,
  movePageChanges,
  neighbourOf,
} from "@/lib/editor/page-actions";
import { forEachSeed } from "@/lib/testing/random";
import type { Random } from "@/lib/testing/random";

const RUNS = 300;
const SIZE = { height: 720, width: 1280 };
const BLUE: Background = { color: "#0000ff", type: "solid" };

/** Sorted keys made by inserts at random spots, with ties when asked. */
const sortedKeys = (random: Random, count: number, ties: boolean) => {
  const keys = generateNKeysBetween(null, null, 1);
  while (keys.length < count) {
    const at = random.int(0, keys.length);
    const before = keys[at - 1] ?? null;
    const after = keys[at] ?? null;
    // Between two equal keys there is no room: that spot can only tie
    const tie =
      before !== null && ((ties && random.chance(0.4)) || before === after);
    keys.splice(at, 0, tie ? before : generateKeyBetween(before, after));
  }
  return keys;
};

const elementsFor = (random: Random, pageId: string) => {
  const count = random.int(0, 5);
  const keys = generateNKeysBetween(null, null, count);
  const elements: DesignElement[] = keys.map((_, index) => ({
    ...createBoxElement("rect", SIZE),
    groupId: random.pick([null, null, "g1", "g2", `${pageId}-g`]),
    id: `${pageId}-e${index}`,
  }));
  return {
    elements,
    positions: new Map(
      elements.map((element, index) => [element.id, keys[index] ?? ""])
    ),
  };
};

/** Pages as the editor shows them: in order, ties broken by id. */
const pageList = (random: Random, ties = random.chance(0.3)): PageView[] => {
  const count = random.int(1, 8);
  const keys = sortedKeys(random, count, ties);
  const ids = random.shuffle(
    Array.from({ length: count }, (_, index) => `page-${index}`)
  );
  return sortPages(
    ids.map((id, index) => {
      const { elements, positions } = elementsFor(random, id);
      return {
        doc: {
          document: { ...createDocument(SIZE), elements },
          positions,
        },
        id,
        position: keys[index] ?? "a0",
      };
    })
  );
};

const hasTies = (pages: readonly PageView[]) =>
  new Set(pages.map((page) => page.position)).size < pages.length;

/** The page order once a change set is applied, worked out on its own. */
const orderAfter = (pages: readonly PageView[], changes: ChangeSet) => {
  const rows = new Map(
    pages.map((page) => [page.id, { id: page.id, position: page.position }])
  );
  for (const [id, change] of changes.pages) {
    if (change.after === null) {
      rows.delete(id);
    } else {
      rows.set(id, { id, position: change.after.position });
    }
  }
  return sortPages(rows.values()).map(({ id }) => id);
};

const idsOf = (pages: readonly PageView[]) => pages.map((page) => page.id);

/** Every page change starts from the page as it was (so undo restores it). */
const expectTrueBefores = (pages: readonly PageView[], changes: ChangeSet) => {
  for (const [id, change] of changes.pages) {
    const page = pages.find((item) => item.id === id);
    expect(change.before, id).toEqual(
      page
        ? { background: page.doc.document.background, position: page.position }
        : null
    );
  }
};

/** An element without its id and group, which a copy changes. */
const withoutIds = (element: DesignElement | undefined) => {
  if (!element) {
    return element;
  }
  const { groupId: _groupId, id: _id, ...rest } = element;
  return rest;
};

/** Which elements share a group, as index pairs: the oracle for groups. */
const groupPairs = (elements: readonly DesignElement[]): string[] =>
  elements.flatMap((first, a) =>
    elements
      .slice(a + 1)
      .flatMap((second, offset) =>
        first.groupId !== null && first.groupId === second.groupId
          ? [`${a}-${a + 1 + offset}`]
          : []
      )
  );

/** Existing pages whose key the change set rewrites. */
const rewritten = (pages: readonly PageView[], changes: ChangeSet) =>
  pages.filter((page) => {
    const change = changes.pages.get(page.id);
    return (
      change !== undefined &&
      change.after !== null &&
      change.after.position !== page.position
    );
  });

describe("addPageChanges", () => {
  it("puts the new page right after the one asked, and rewrites no other page's key", () => {
    forEachSeed(RUNS, (random) => {
      const pages = pageList(random);
      const after = random.pick(pages);
      const changes = addPageChanges(pages, after.id, "new", BLUE);
      const expected = idsOf(pages);
      expected.splice(expected.indexOf(after.id) + 1, 0, "new");
      expect(orderAfter(pages, changes)).toEqual(expected);
      expect(changes.pages.get("new")?.after?.background).toEqual(BLUE);
      const key = changes.pages.get("new")?.after?.position ?? "";
      expect(positionKey.safeParse(key).success, key).toBe(true);
      expect(changes.elements.size).toBe(0);
      expectTrueBefores(pages, changes);
      if (!hasTies(pages)) {
        expect(rewritten(pages, changes)).toEqual([]);
      }
    });
  });
});

describe("movePageChanges", () => {
  it("leaves the pages in the order asked, rewriting one key", () => {
    let moved = 0;
    forEachSeed(RUNS, (random) => {
      const pages = pageList(random);
      const page = random.pick(pages);
      const index = random.int(0, pages.length - 1);
      const expected = idsOf(pages).filter((id) => id !== page.id);
      expected.splice(index, 0, page.id);
      const changes = movePageChanges(pages, page.id, index);
      if (changes === null) {
        // Null only when there's nothing to do
        expect(expected).toEqual(idsOf(pages));
        return;
      }
      moved += 1;
      expect(orderAfter(pages, changes)).toEqual(expected);
      expect(changes.elements.size).toBe(0);
      expectTrueBefores(pages, changes);
      // One key is the fewest a move can rewrite. It isn't always the moved
      // page's: one step forward, the page it passes gets the new key
      if (!hasTies(pages)) {
        expect(rewritten(pages, changes)).toHaveLength(1);
      }
    });
    expect(moved).toBeGreaterThan(RUNS / 2);
  });
});

describe("deletePageChanges", () => {
  it("deletes the page and writes out every element on it, never the last page", () => {
    forEachSeed(RUNS, (random) => {
      const pages = pageList(random);
      const page = random.pick(pages);
      const changes = deletePageChanges(pages, page.id);
      if (pages.length === 1) {
        expect(changes).toBeNull();
        return;
      }
      expect(changes).not.toBeNull();
      expect([...(changes?.pages.keys() ?? [])]).toEqual([page.id]);
      expect(changes?.pages.get(page.id)?.after).toBeNull();
      expectTrueBefores(pages, changes ?? ({} as ChangeSet));
      expect(orderAfter(pages, changes ?? ({} as ChangeSet))).toEqual(
        idsOf(pages).filter((id) => id !== page.id)
      );
      // Undo brings every element back where it was
      const restored = [...(changes?.elements ?? new Map()).entries()].map(
        ([id, change]) => {
          expect(change.after, id).toBeNull();
          return change.before;
        }
      );
      expect(restored).toEqual(
        page.doc.document.elements.map((element) => ({
          element,
          pageId: page.id,
          position: page.doc.positions.get(element.id),
        }))
      );
    });
    expect(deletePageChanges([], "missing")).toBeNull();
  });
});

describe("duplicatePageChanges", () => {
  it("copies the page right after it: every element, a fresh id each, same keys and groups", () => {
    forEachSeed(RUNS, (random) => {
      const pages = pageList(random);
      const source = random.pick(pages);
      let next = 0;
      const changes = duplicatePageChanges(pages, source.id, "copy", () => {
        next += 1;
        return `fresh-${next}`;
      });
      if (!changes) {
        throw new Error("No change set for a page that exists");
      }
      const expected = idsOf(pages);
      expected.splice(expected.indexOf(source.id) + 1, 0, "copy");
      expect(orderAfter(pages, changes)).toEqual(expected);
      expect(changes.pages.get("copy")?.after?.background).toEqual(
        source.doc.document.background
      );
      expectTrueBefores(pages, changes);
      if (!hasTies(pages)) {
        expect(rewritten(pages, changes)).toEqual([]);
      }

      const originals = source.doc.document.elements;
      const copies = [...changes.elements.values()].map(({ after, before }) => {
        expect(before).toBeNull();
        return after;
      });
      const elements = copies.map((copy) => copy?.element);
      expect(elements.map((element) => element?.id)).toEqual(
        originals.map((_, index) => `fresh-${index + 1}`)
      );
      expect(copies.map((copy) => copy?.pageId)).toEqual(
        originals.map(() => "copy")
      );
      expect(copies.map((copy) => copy?.position)).toEqual(
        originals.map(({ id }) => source.doc.positions.get(id))
      );
      expect(elements.map(withoutIds)).toEqual(originals.map(withoutIds));
      // Copies share a group exactly when their originals did, and a copied
      // group is a new one, never a group the source page uses
      const copied = elements.filter(
        (element): element is DesignElement => element !== undefined
      );
      expect(groupPairs(copied)).toEqual(groupPairs(originals));
      const sourceGroups = new Set(originals.map(({ groupId }) => groupId));
      for (const { groupId } of copied) {
        expect(
          groupId !== null && sourceGroups.has(groupId),
          String(groupId)
        ).toBe(false);
      }
    });
  });

  it("is null for a page that isn't there", () => {
    expect(duplicatePageChanges([], "missing", "copy", () => "x")).toBeNull();
  });
});

describe("neighbourOf", () => {
  it("is the next page, else the one before, and none only for a single page", () => {
    forEachSeed(RUNS, (random) => {
      const pages = pageList(random);
      for (const [index, page] of pages.entries()) {
        const expected = (pages[index + 1] ?? pages[index - 1])?.id;
        expect(neighbourOf(pages, page.id)).toBe(expected);
        expect(expected === undefined).toBe(pages.length === 1);
      }
    });
  });
});
