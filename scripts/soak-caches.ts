// Heap soak for the module caches that take free-form keys (plan 06, find
// every memory leak). Each round measures 10,000 font sizes no earlier round
// used, as auto-fit's search and corner-scaling do, and resolves 10,000 CSS
// colours, through the real modules with a stand-in canvas (Node has none).
// Heap growth is compared from round 2 on, so warm-up isn't counted.
//
// Run: node --expose-gc --import tsx scripts/soak-caches.ts

import { effectRgba } from "@/lib/photo-effects/color";
import { canvasMeasurer } from "@/lib/text/canvas";

const ROUNDS = 10;
const PER_ROUND = 10_000;
const MB = 1024 * 1024;

const log = (text: string) => process.stdout.write(`${text}\n`);

// Just enough of a canvas for the two modules: measureText and a 1×1 read
const context = {
  fillRect: () => null,
  fillStyle: "",
  font: "",
  fontKerning: "auto",
  getImageData: () => ({ data: new Uint8ClampedArray([1, 2, 3, 255]) }),
  measureText: () => ({ fontBoundingBoxAscent: 9, fontBoundingBoxDescent: 3 }),
};
Object.assign(globalThis, {
  document: {
    createElement: () => ({ getContext: () => context, height: 0, width: 0 }),
    fonts: { check: () => true },
  },
});

const collect = () => {
  if (!globalThis.gc) {
    throw new Error("Run with node --expose-gc");
  }
  globalThis.gc();
  globalThis.gc();
  return process.memoryUsage().heapUsed;
};

const round = (index: number) => {
  for (let step = 0; step < PER_ROUND; step += 1) {
    const unique = index * PER_ROUND + step;
    const size = 12 + unique / 1000;
    canvasMeasurer.fontBox({
      font: `700 ${size.toFixed(3)}px Inter`,
      fontSize: size,
      letterSpacing: 0,
    });
    effectRgba(
      `rgb(${unique % 256} ${Math.floor(unique / 256) % 256} ${Math.floor(unique / 65_536) % 256} / 0.5)`
    );
  }
};

const heap: number[] = [collect()];
for (let index = 1; index <= ROUNDS; index += 1) {
  round(index);
  heap.push(collect());
}
const at = (index: number) => ((heap[index] ?? 0) / MB).toFixed(2);
log(`heapUsed MB: start ${at(0)}, round 2 ${at(2)}, round 10 ${at(ROUNDS)}`);
log(
  `growth from round 2 to round 10: ${(((heap[ROUNDS] ?? 0) - (heap[2] ?? 0)) / MB).toFixed(2)} MB over ${(ROUNDS - 2) * PER_ROUND} new font sizes and colours`
);
