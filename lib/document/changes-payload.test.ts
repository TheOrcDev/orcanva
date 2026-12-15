import { describe, expect, it } from "vitest";

import {
  LEGACY_CLIENT_VERSION,
  changesPayload,
  changesWritesOf,
} from "@/lib/document/changes-payload";
import { createBoxElement } from "@/lib/document/factories";
import { DOCUMENT_VERSION, MAX_PAGES } from "@/lib/document/schema";

const PAGE = { height: 720, width: 1280 };
const CLIENT = "6d3f1d2a-7c1e-4a8e-9a37-0b8f6f1c2d3e";
const rect = { ...createBoxElement("rect", PAGE), id: "r1" };
const blue = { color: "#0000ff", type: "solid" } as const;

describe("changesPayload", () => {
  it("reads a tab from before pages: its page is the size and the first page's background", () => {
    const parsed = changesPayload.parse({
      clientId: CLIENT,
      deletes: ["gone"],
      elements: [{ data: rect, mode: "update", position: "a0" }],
      page: { background: blue, height: 1080, width: 1920 },
    });
    expect(changesWritesOf(parsed)).toEqual({
      clientVersion: LEGACY_CLIENT_VERSION,
      deletes: ["gone"],
      firstPageBackground: blue,
      name: null,
      pageDeletes: [],
      pages: [],
      size: { height: 1080, width: 1920 },
      writes: [{ data: rect, mode: "update", pageId: null, position: "a0" }],
    });
  });

  it("reads pages, page deletes, the size and each element's page", () => {
    const parsed = changesPayload.parse({
      clientId: CLIENT,
      deletes: [],
      documentVersion: DOCUMENT_VERSION,
      elements: [{ data: rect, mode: "create", pageId: "p2", position: "a0" }],
      name: "Carousel",
      pageDeletes: ["p3"],
      pages: [{ background: blue, id: "p2", mode: "create", position: "a1" }],
      size: { height: 1350, width: 1080 },
    });
    expect(changesWritesOf(parsed)).toEqual({
      clientVersion: DOCUMENT_VERSION,
      deletes: [],
      firstPageBackground: null,
      name: "Carousel",
      pageDeletes: ["p3"],
      pages: [{ background: blue, id: "p2", mode: "create", position: "a1" }],
      size: { height: 1350, width: 1080 },
      writes: [{ data: rect, mode: "create", pageId: "p2", position: "a0" }],
    });
  });

  it("takes a batch without a document version as from code before mockups", () => {
    const parsed = changesPayload.parse({
      clientId: CLIENT,
      deletes: [],
      elements: [],
    });
    expect(changesWritesOf(parsed).clientVersion).toBe(2);
    expect(LEGACY_CLIENT_VERSION).toBeLessThan(DOCUMENT_VERSION);
  });

  // Plan 07: a key that only matched the base-62 pattern was stored, and
  // then every editor's next reorder beside it threw "invalid order key"
  it("refuses element and page positions the editor can't build on", () => {
    const base = { clientId: CLIENT, deletes: [] };
    for (const position of ["b0", "a10", "A0", "zz"]) {
      expect(
        changesPayload.safeParse({
          ...base,
          elements: [{ data: rect, mode: "update", position }],
        }).success,
        position
      ).toBe(false);
      expect(
        changesPayload.safeParse({
          ...base,
          elements: [],
          pages: [{ background: blue, id: "p2", mode: "create", position }],
        }).success,
        position
      ).toBe(false);
    }
  });

  // Plan 07: JS and Postgres sort these two ids in opposite orders, so a
  // new page may not have one; a page already stored under one still works
  it("refuses a new page whose id JS and SQL sort differently, not an existing one", () => {
    const base = { clientId: CLIENT, deletes: [], elements: [] };
    for (const id of ["\u{10000}", "\uE000", "page one", "é"]) {
      expect(
        changesPayload.safeParse({
          ...base,
          pages: [{ background: blue, id, mode: "create", position: "a1" }],
        }).success,
        id
      ).toBe(false);
      expect(
        changesPayload.safeParse({
          ...base,
          pages: [{ background: blue, id, mode: "update", position: "a1" }],
        }).success,
        id
      ).toBe(true);
      expect(
        changesPayload.safeParse({
          ...base,
          elements: [
            { data: rect, mode: "update", pageId: id, position: "a1" },
          ],
          pageDeletes: [id],
        }).success,
        id
      ).toBe(true);
    }
    expect(
      changesPayload.safeParse({
        ...base,
        pages: [
          { background: blue, id: CLIENT, mode: "create", position: "a1" },
        ],
      }).success
    ).toBe(true);
  });

  it("refuses the same page twice, bad page ids and too many pages", () => {
    const base = { clientId: CLIENT, deletes: [], elements: [] };
    const page = { background: blue, id: "p", mode: "update", position: "a0" };
    expect(
      changesPayload.safeParse({ ...base, pages: [page, page] }).success
    ).toBe(false);
    expect(
      changesPayload.safeParse({ ...base, pages: [{ ...page, id: "" }] })
        .success
    ).toBe(false);
    expect(
      changesPayload.safeParse({ ...base, pageDeletes: ["x".repeat(65)] })
        .success
    ).toBe(false);
    expect(
      changesPayload.safeParse({
        ...base,
        pages: Array.from({ length: MAX_PAGES * 2 + 1 }, (_, index) => ({
          ...page,
          id: `p${index}`,
        })),
      }).success
    ).toBe(false);
    expect(
      changesPayload.safeParse({
        ...base,
        elements: [{ data: rect, mode: "update", pageId: "", position: "a0" }],
      }).success
    ).toBe(false);
  });

  it("refuses a size outside the canvas limits", () => {
    expect(
      changesPayload.safeParse({
        clientId: CLIENT,
        deletes: [],
        elements: [],
        size: { height: 10, width: 1280 },
      }).success
    ).toBe(false);
  });
});
