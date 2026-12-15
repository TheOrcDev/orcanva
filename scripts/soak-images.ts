// Heap soak for the editor's decoded-image cache (plan 06, slice 2). Each
// round opens a design of 20 photos the tab hasn't seen, as moving from
// design to design in one tab does, through the real lib/editor/image-cache
// with a stand-in Image that holds 256 KB, about what a 256×256 decoded
// bitmap takes (Node has no Image). Memory (JS heap plus array buffers) is
// compared from round 2.
//
// Run: node --expose-gc --import tsx scripts/soak-images.ts

import type { EditorAsset } from "@/lib/editor/store";

const ROUNDS = 10;
const PHOTOS = 20;
const DECODED_BYTES = 256 * 1024;
const MB = 1024 * 1024;

const log = (text: string) => process.stdout.write(`${text}\n`);

class StandInImage {
  decoding = "auto";
  src = "";
  pixels = new Uint8Array(DECODED_BYTES).fill(1);
  decoded = false;

  decode() {
    this.decoded = true;
    return Promise.resolve();
  }
}
Object.assign(globalThis, { Image: StandInImage });

const { loadImage, setAssetUrls } = await import("@/lib/editor/image-cache");

const collect = () => {
  if (!globalThis.gc) {
    throw new Error("Run with node --expose-gc");
  }
  globalThis.gc();
  globalThis.gc();
  // A decoded bitmap lives outside the JS heap, as these bytes do
  const { arrayBuffers, heapUsed } = process.memoryUsage();
  return heapUsed + arrayBuffers;
};

const openDesign = async (round: number) => {
  const assets: EditorAsset[] = Array.from({ length: PHOTOS }, (_, index) => ({
    height: 256,
    id: `asset-${round}-${index}`,
    name: `photo ${index}`,
    sourceAssetId: null,
    url: `/api/assets/${round}-${index}`,
    variant: null,
    width: 256,
  }));
  setAssetUrls(assets);
  await Promise.all(assets.map((asset) => loadImage(asset.url)));
};

const heap: number[] = [collect()];
for (let round = 1; round <= ROUNDS; round += 1) {
  // oxlint-disable-next-line no-await-in-loop -- one design after another
  await openDesign(round);
  heap.push(collect());
}
const at = (index: number) => ((heap[index] ?? 0) / MB).toFixed(2);
log(
  `heapUsed + arrayBuffers MB: start ${at(0)}, round 2 ${at(2)}, round 10 ${at(ROUNDS)}`
);
log(
  `growth from round 2 to round 10: ${(((heap[ROUNDS] ?? 0) - (heap[2] ?? 0)) / MB).toFixed(2)} MB over ${(ROUNDS - 2) * PHOTOS} new photos`
);
