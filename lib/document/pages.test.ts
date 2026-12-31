import { describe, expect, it } from "vitest";

import {
  MOCKUPS_VERSION,
  PAGES_VERSION,
  documentVersionFor,
  firstPageIdOf,
  resolvePageId,
  sortPages,
} from "@/lib/document/pages";
import { DOCUMENT_VERSION } from "@/lib/document/schema";

describe("resolvePageId", () => {
  it("takes the page a write names", () => {
    expect(resolvePageId("p2", "p1", "first")).toBe("p2");
  });

  it("leaves an element on its page when a write names none", () => {
    expect(resolvePageId(null, "p1", "first")).toBe("p1");
    expect(resolvePageId(undefined, "p1", "first")).toBe("p1");
  });

  it("puts a new element from a tab from before pages on the first page", () => {
    expect(resolvePageId(null, null, "first")).toBe("first");
  });
});

describe("pages", () => {
  it("gives a design's first page the design's id", () => {
    expect(firstPageIdOf("d1")).toBe("d1");
  });

  it("sorts pages by position, then id", () => {
    expect(
      sortPages([
        { id: "c", position: "a1" },
        { id: "b", position: "a0" },
        { id: "a", position: "a1" },
      ]).map((page) => page.id)
    ).toEqual(["b", "a", "c"]);
  });
});

describe("documentVersionFor", () => {
  it("keeps a one-page design editable by code from before pages", () => {
    expect(documentVersionFor(1)).toBe(1);
    expect(documentVersionFor(1, [{ type: "image" }, null, "text"])).toBe(1);
  });

  it("gives a design with more pages the pages version", () => {
    expect(documentVersionFor(3)).toBe(PAGES_VERSION);
  });

  it("requires version 4 only for tight mockup boxes", () => {
    const padded = { type: "mockup" };
    const tight = { ...padded, tightBox: true };
    expect(documentVersionFor(1, [{ type: "rect" }, padded])).toBe(3);
    expect(documentVersionFor(4, [padded])).toBe(3);
    expect(documentVersionFor(1, [padded, tight])).toBe(MOCKUPS_VERSION);
    expect(documentVersionFor(4, [tight, padded])).toBe(MOCKUPS_VERSION);
    expect(MOCKUPS_VERSION).toBeGreaterThan(PAGES_VERSION);
    expect(MOCKUPS_VERSION).toBe(DOCUMENT_VERSION);
  });
});
