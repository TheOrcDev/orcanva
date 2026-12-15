// Heap soak for the editor store (plan 06, step 1). A design of 20 photos
// in a real editor store; each of 10 rounds makes 1,000 edits (moving a
// photo), then undoes 50 and redoes them. No server confirms the writes,
// so the queue of unsent writes is at its largest. The JS heap is compared
// from round 2.
//
// Run: node --expose-gc --import tsx scripts/soak-store.ts

import { createDocument, createImageElement } from "@/lib/document/factories";
import { createEditorStore } from "@/lib/editor/store";

const ROUNDS = 10;
const EDITS = 1000;
const UNDOS = 50;
const PHOTOS = 20;
const MB = 1024 * 1024;
const PAGE = { height: 720, width: 1280 };

const log = (text: string) => process.stdout.write(`${text}\n`);

const collect = () => {
  if (!globalThis.gc) {
    throw new Error("Run with node --expose-gc");
  }
  globalThis.gc();
  globalThis.gc();
  return process.memoryUsage().heapUsed;
};

const assets = Array.from({ length: PHOTOS }, (_, index) => ({
  height: 600,
  id: crypto.randomUUID(),
  name: `photo ${index}`,
  sourceAssetId: null,
  url: `/api/assets/${index}`,
  variant: null,
  width: 800,
}));
const store = createEditorStore({
  assets,
  designId: crypto.randomUUID(),
  document: {
    ...createDocument(PAGE),
    elements: assets.map((asset) => createImageElement(asset, PAGE)),
  },
  hasThumbnail: false,
  libraryIds: [],
  name: "Design",
  role: "owner",
  viewer: null,
  visibility: "private",
});

let step = 0;
const round = () => {
  for (let edit = 0; edit < EDITS; edit += 1) {
    step += 1;
    const moved = step % PHOTOS;
    const x = step % PAGE.width;
    store.getState().change((document) => ({
      ...document,
      elements: document.elements.map((element, index) =>
        index === moved ? { ...element, x } : element
      ),
    }));
  }
  for (let undo = 0; undo < UNDOS; undo += 1) {
    store.getState().undo();
  }
  for (let redo = 0; redo < UNDOS; redo += 1) {
    store.getState().redo();
  }
};

const heap: number[] = [collect()];
for (let index = 1; index <= ROUNDS; index += 1) {
  round();
  heap.push(collect());
}
const at = (index: number) => ((heap[index] ?? 0) / MB).toFixed(2);
const { pending } = store.getState();
log(`heapUsed MB: start ${at(0)}, round 2 ${at(2)}, round 10 ${at(ROUNDS)}`);
log(
  `growth from round 2 to round 10: ${(((heap[ROUNDS] ?? 0) - (heap[2] ?? 0)) / MB).toFixed(2)} MB over ${(ROUNDS - 2) * EDITS} edits; unsent element writes ${pending.elements.size}, x of photo 1 ${store.getState().doc.document.elements[1]?.x}`
);
