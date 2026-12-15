import { expect, it } from "vitest";

import { createDocument } from "@/lib/document/factories";
import type { DesignDocument } from "@/lib/document/schema";
import { drawDownloadPages } from "@/lib/export/draw-pages";

const SIZE = { height: 100, width: 100 };

// A design of `ids` pages showing `activePageId`, and a log of what the
// download did, each step naming the page it was for
const setup = (ids: string[], activePageId: string) => {
  const pages = ids.map((id) => ({
    doc: { document: createDocument(SIZE) },
    id,
  }));
  const idOf = (document: DesignDocument) =>
    pages.find((page) => page.doc.document === document)?.id ?? "?";
  const log: string[] = [];
  let editingText: string | null = "text-1";
  const state = {
    activePageId,
    pages,
    setEditingText: (id: null) => {
      editingText = id;
      log.push("end text edit");
    },
  };
  // Every preparation, whoever asks for it
  const prepare = async (document: DesignDocument) => {
    log.push(`prepare ${idOf(document)}`);
    await Promise.resolve();
  };
  const steps = {
    drawActive: async (document: DesignDocument) => {
      log.push(`draw ${idOf(document)} from the canvas`);
      await Promise.resolve();
      return new Blob([idOf(document)]);
    },
    // The off-screen render prepares its page itself
    drawOffscreen: async (document: DesignDocument) => {
      await prepare(document);
      log.push(`draw ${idOf(document)} off screen`);
      return new Blob([idOf(document)]);
    },
    frame: async () => {
      log.push(editingText === null ? "frame" : "frame mid-edit");
      await Promise.resolve();
    },
    onPage: (index: number, total: number) => {
      log.push(`page ${index + 1} of ${total}`);
    },
    prepare,
  };
  const prepared = (id: string) =>
    log.filter((entry) => entry === `prepare ${id}`).length;
  return { log, prepared, state, steps };
};

it("prepares the page on screen once for a single-page download, after the text edit is committed", async () => {
  const { log, prepared, state, steps } = setup(["a", "b"], "b");

  const blobs = await drawDownloadPages(() => state, false, steps);

  expect(blobs).toHaveLength(1);
  expect(prepared("b")).toBe(1);
  expect(prepared("a")).toBe(0);
  expect(log).toEqual([
    "end text edit",
    "frame",
    "page 1 of 1",
    "prepare b",
    "draw b from the canvas",
  ]);
});

it("prepares every page of a multi-page download exactly once, the one on screen included", async () => {
  const { log, prepared, state, steps } = setup(["a", "b", "c"], "b");

  const blobs = await drawDownloadPages(() => state, true, steps);

  expect(blobs).toHaveLength(3);
  for (const id of ["a", "b", "c"]) {
    expect(prepared(id)).toBe(1);
  }
  expect(log).toEqual([
    "end text edit",
    "frame",
    "page 1 of 3",
    "prepare a",
    "draw a off screen",
    "page 2 of 3",
    "prepare b",
    "draw b from the canvas",
    "page 3 of 3",
    "prepare c",
    "draw c off screen",
  ]);
});
