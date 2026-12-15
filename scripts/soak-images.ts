// Heap soak for the editor's decoded-image cache (plan 06, slice 2). A
// signed-in viewer owns 10 designs of 20 photos each, so the editor's assets
// are their whole library of 200 (app/design/[id]/page.tsx). Each round opens
// the next design in a real editor store, wired the way the editor wires it
// (lib/editor/editor-images.ts), draws its 20 photos, and closes it. Images
// are a stand-in that holds 256 KB, about what a 256×256 decoded bitmap
// takes (Node has no Image). Memory (JS heap plus array buffers) is compared
// from round 2.
//
// Run: node --expose-gc --import tsx scripts/soak-images.ts

import type { DesignDocument } from "@/lib/document/schema";
import type { EditorAsset, EditorStoreApi } from "@/lib/editor/store";

const ROUNDS = 10;
const PHOTOS = 20;
const DECODED_BYTES = 256 * 1024;
const MB = 1024 * 1024;
const PAGE = { height: 720, width: 1280 };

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
const { createDocument, createImageElement } =
  await import("@/lib/document/factories");
const { createEditorStore } = await import("@/lib/editor/store");

// Code from before lib/editor/editor-images.ts (728e2e2, 880b643) had its
// hook give every asset the store knows to setAssetUrls
const beforeWiring = (store: EditorStoreApi) => {
  setAssetUrls(store.getState().assets);
  return store.subscribe((state, previous) => {
    if (state.assets !== previous.assets) {
      setAssetUrls(state.assets);
    }
  });
};
const watchEditorImages = await import("@/lib/editor/editor-images").then(
  (module) => module.watchEditorImages,
  () => beforeWiring
);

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

const designs: EditorAsset[][] = Array.from({ length: ROUNDS }, (_, design) =>
  Array.from({ length: PHOTOS }, (__, index) => ({
    height: 256,
    id: crypto.randomUUID(),
    name: `photo ${design}-${index}`,
    sourceAssetId: null,
    url: `/api/assets/${design}-${index}`,
    variant: null,
    width: 256,
  }))
);
const library = designs.flat();

const openDesign = async (photos: readonly EditorAsset[]) => {
  const document: DesignDocument = {
    ...createDocument(PAGE),
    elements: photos.map((photo) => createImageElement(photo, PAGE)),
  };
  const store = createEditorStore({
    assets: library,
    designId: crypto.randomUUID(),
    document,
    hasThumbnail: false,
    libraryIds: library.map((asset) => asset.id),
    name: "Design",
    role: "owner",
    viewer: null,
    visibility: "private",
  });
  const close = watchEditorImages(store);
  await Promise.all(photos.map((photo) => loadImage(photo.url)));
  close();
};

const heap: number[] = [collect()];
for (const photos of designs) {
  // oxlint-disable-next-line no-await-in-loop -- one design after another
  await openDesign(photos);
  heap.push(collect());
}
const at = (index: number) => ((heap[index] ?? 0) / MB).toFixed(2);
log(
  `heapUsed + arrayBuffers MB: start ${at(0)}, round 2 ${at(2)}, round 10 ${at(ROUNDS)}`
);
log(
  `growth from round 2 to round 10: ${(((heap[ROUNDS] ?? 0) - (heap[2] ?? 0)) / MB).toFixed(2)} MB over ${(ROUNDS - 2) * PHOTOS} new photos (library of ${library.length})`
);
