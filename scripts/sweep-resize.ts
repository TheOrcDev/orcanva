// Magic resize at sizes from a typical template (7 elements) to the limit
// (500), on the layout scripts/bench-hot-paths.ts uses: half photos, half
// shapes. Prints the median (or, with "mean", the mean) ms per resize to
// 1080×1080 for each size (plan 01, slice 1).
//
// Run: node --import tsx scripts/sweep-resize.ts [median|mean]

import {
  createBoxElement,
  createDocument,
  createImageElement,
} from "@/lib/document/factories";
import type { DesignDocument, TextElement } from "@/lib/document/schema";
import { magicResize } from "@/lib/editor/magic-resize";

const PAGE = { height: 720, width: 1280 };
const SQUARE = { height: 1080, width: 1080 };
const SIZES = [7, 15, 50, 100, 250, 500];
const WARM_UPS = 5;

const log = (text: string) => process.stdout.write(`${text}\n`);

const designOf = (count: number): DesignDocument => {
  const photos = Math.ceil(count / 2);
  const assets = Array.from({ length: photos }, (_, index) => ({
    height: 600,
    id: crypto.randomUUID(),
    name: `photo ${index}`,
    width: 800,
  }));
  return {
    ...createDocument(PAGE),
    elements: [
      ...assets.map((asset, index) => ({
        ...createImageElement(asset, PAGE),
        x: (index * 37) % PAGE.width,
        y: (index * 53) % PAGE.height,
      })),
      ...Array.from({ length: count - photos }, (_, index) => ({
        ...createBoxElement(index % 2 ? "rect" : "ellipse", PAGE),
        x: (index * 41) % PAGE.width,
        y: (index * 29) % PAGE.height,
      })),
    ],
  };
};

const measure = (text: TextElement) => ({
  height: text.fontSize * 1.2,
  width: text.text.length * text.fontSize * 0.5,
});

const useMean = process.argv[2] === "mean";
for (const count of SIZES) {
  const design = designOf(count);
  const runs = count >= 250 ? 30 : 300;
  for (let warm = 0; warm < WARM_UPS; warm += 1) {
    magicResize(design, SQUARE, measure);
  }
  const times: number[] = [];
  for (let run = 0; run < runs; run += 1) {
    const start = performance.now();
    magicResize(design, SQUARE, measure);
    times.push(performance.now() - start);
  }
  const middle =
    times.toSorted((a, b) => a - b)[Math.floor(runs / 2)] ?? Number.NaN;
  const mean = times.reduce((sum, time) => sum + time, 0) / runs;
  log(`${count}\t${(useMean ? mean : middle).toFixed(4)} ms`);
}
