// Timings for the pure-JS paths a user waits on (plan 01). Each case runs
// at the largest input the app allows (500 elements, the whole graphics
// catalog, a 20 MB ZIP entry, a 30-page ZIP), warms up, then reports the median of its
// runs in ms per operation.
//
// Run: node --import tsx scripts/bench-hot-paths.ts

import { readFileSync } from "node:fs";

import {
  createBoxElement,
  createDocument,
  createImageElement,
  createTextElement,
} from "@/lib/document/factories";
import { designDocumentSchema } from "@/lib/document/schema";
import type { DesignDocument, TextElement } from "@/lib/document/schema";
import { magicResize } from "@/lib/editor/magic-resize";
import { createEditorStore } from "@/lib/editor/store";
import { crc32, zipParts } from "@/lib/export/zip";
import { catalogIndexSchema } from "@/lib/graphics/catalog-data";
import { prepareSearch, searchGraphics } from "@/lib/graphics/search";

const ELEMENTS = 500;
const PAGE = { height: 720, width: 1280 };
const ZIP_ENTRY_BYTES = 20 * 1024 * 1024;

const log = (text: string) => process.stdout.write(`${text}\n`);

const median = (values: number[]) => {
  const sorted = values.toSorted((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};

const bench = (name: string, runs: number, work: (run: number) => unknown) => {
  for (let run = 0; run < Math.min(runs, 5); run += 1) {
    work(run);
  }
  const times: number[] = [];
  for (let run = 0; run < runs; run += 1) {
    const start = performance.now();
    work(run);
    times.push(performance.now() - start);
  }
  log(`${name}: ${median(times).toFixed(3)} ms/op (median of ${runs})`);
};

const photo = (index: number) => ({
  height: 600,
  id: crypto.randomUUID(),
  name: `photo ${index}`,
  sourceAssetId: null,
  url: `/api/assets/${index}`,
  variant: null,
  width: 800,
});
const assets = Array.from({ length: ELEMENTS / 2 }, (_, index) => photo(index));
const document: DesignDocument = {
  ...createDocument(PAGE),
  elements: [
    ...assets.map((asset, index) => ({
      ...createImageElement(asset, PAGE),
      x: (index * 37) % PAGE.width,
      y: (index * 53) % PAGE.height,
    })),
    ...assets.map((_, index) => ({
      ...createBoxElement(index % 2 ? "rect" : "ellipse", PAGE),
      x: (index * 41) % PAGE.width,
      y: (index * 29) % PAGE.height,
    })),
  ],
};

const store = createEditorStore({
  assets,
  designId: crypto.randomUUID(),
  document,
  hasThumbnail: false,
  libraryIds: [],
  name: "Bench",
  role: "owner",
  viewer: null,
  visibility: "private",
});
bench("store change, 500 elements (one drag step)", 400, (run) => {
  const moved = run % ELEMENTS;
  store.getState().change((current) => ({
    ...current,
    elements: current.elements.map((element, index) =>
      index === moved ? { ...element, x: run % PAGE.width } : element
    ),
  }));
});

bench("document schema parse, 500 elements", 100, () =>
  designDocumentSchema.parse(document)
);

const measure = (text: TextElement) => ({
  height: text.fontSize * 1.2,
  width: text.text.length * text.fontSize * 0.5,
});
bench("magicResize, 500 photos and shapes to 1080×1080", 50, () =>
  magicResize(document, { height: 1080, width: 1080 }, measure)
);
// A third of them text, so columns get laid out too
const withText: DesignDocument = {
  ...document,
  elements: document.elements.map((element, index) =>
    index % 3 === 0
      ? {
          ...createTextElement(index % 2 ? "heading" : "body", PAGE),
          text: `Line ${index}`,
          x: element.x,
          y: element.y,
        }
      : element
  ),
};
bench("magicResize, 500 elements with text to 1080×1080", 50, () =>
  magicResize(withText, { height: 1080, width: 1080 }, measure)
);

const index = catalogIndexSchema.parse(
  JSON.parse(
    readFileSync("public/graphics/71b9183f3686/index.json", "utf-8")
  ) as unknown
);
bench("prepareSearch, whole catalog", 20, () => prepareSearch(index));
const search = prepareSearch(index);
for (const query of ["a", "star", "red heart", "zzzz"]) {
  bench(`searchGraphics "${query}", ${index.rows.length} rows`, 100, () =>
    searchGraphics(search, query, "all")
  );
}

const entry = new Uint8Array(ZIP_ENTRY_BYTES).map((_, at) => (at * 31) % 251);
bench("crc32, 20 MB", 10, () => crc32(entry));
// A 30-page export of 3 MB images: the whole archive, headers and all
const pages = Array.from({ length: 30 }, (_, page) => ({
  data: new Uint8Array(3 * 1024 * 1024).map((__, at) => (at * 7 + page) % 253),
  modified: new Date(2026, 11, 15),
  name: `design-${page + 1}.png`,
}));
bench("crc32 alone, 30 pages of 3 MB", 10, () =>
  pages.map((page) => crc32(page.data))
);
bench("zipParts, 30 pages of 3 MB", 10, () => zipParts(pages));
