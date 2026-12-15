import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  createDocument,
  createImageElement,
  createMockupElement,
} from "@/lib/document/factories";
import type { DesignDocument } from "@/lib/document/schema";
import type { EditorAsset } from "@/lib/editor/store";
import { DEVICES } from "@/lib/mockups/catalog";

// Decoded images kept that nothing pins (lib/editor/image-cache.ts)
const CLOSED_DESIGN_IMAGES = 16;
const PAGE = { height: 720, width: 1280 };

// Node has no Image: a stand-in that decodes at once
let created = 0;

class StandInImage {
  decoding = "auto";
  src = "";
  decoded = false;

  constructor() {
    created += 1;
  }

  decode() {
    this.decoded = true;
    return Promise.resolve();
  }
}
vi.stubGlobal("Image", StandInImage);

// The cache is module state, so each test starts from a fresh copy
const fresh = async () => {
  vi.resetModules();
  const cache = await import("@/lib/editor/image-cache");
  const images = await import("@/lib/editor/editor-images");
  const { createEditorStore } = await import("@/lib/editor/store");
  return { cache, createEditorStore, images };
};

const photos = (name: string, count: number): EditorAsset[] =>
  Array.from({ length: count }, (_, index) => ({
    height: 600,
    id: crypto.randomUUID(),
    name: `${name} ${index}`,
    sourceAssetId: null,
    url: `/api/assets/${name}-${index}`,
    variant: null,
    width: 800,
  }));

const showing = (assets: readonly EditorAsset[]): DesignDocument => ({
  ...createDocument(PAGE),
  elements: assets.map((asset) => createImageElement(asset, PAGE)),
});

// Each photo on the screen of a device
const onDevices = (assets: readonly EditorAsset[]): DesignDocument => {
  const [device] = DEVICES;
  if (!device) {
    throw new Error("The mockup catalog is empty");
  }
  return {
    ...createDocument(PAGE),
    elements: assets.map((asset) =>
      createMockupElement(PAGE, device, asset.id, asset)
    ),
  };
};

// A signed-in viewer's editor: their whole library, then the design's photos
const openEditor = async (
  library: readonly EditorAsset[],
  used: readonly EditorAsset[],
  document: DesignDocument = showing(used)
) => {
  const { cache, createEditorStore, images } = await fresh();
  const store = createEditorStore({
    assets: [...library, ...used],
    designId: "d",
    document,
    hasThumbnail: false,
    libraryIds: library.map((asset) => asset.id),
    name: "Design",
    role: "owner",
    viewer: null,
    visibility: "public",
  });
  const close = images.watchEditorImages(store);
  return { cache, close, images, store };
};

const kept = (
  cache: { getLoadedImage: (url: string) => unknown },
  assets: readonly EditorAsset[]
) => assets.filter((asset) => cache.getLoadedImage(asset.url)).length;

beforeEach(() => {
  created = 0;
});

describe("editor images", () => {
  it("keeps the design's photos decoded, not the viewer's whole library", async () => {
    const library = photos("library", 40);
    const used = photos("used", 3);
    const { cache } = await openEditor(library, used);
    // The design's photos first: the oldest, so only the pin keeps them
    await Promise.all(used.map((asset) => cache.loadImage(asset.url)));
    await Promise.all(library.map((asset) => cache.loadImage(asset.url)));

    expect(kept(cache, used)).toBe(3);
    expect(kept(cache, library)).toBe(CLOSED_DESIGN_IMAGES);
  });

  it("keeps the photos on mockups' screens decoded", async () => {
    const used = photos("screen", CLOSED_DESIGN_IMAGES + 1);
    const { cache } = await openEditor([], used, onDevices(used));
    await Promise.all(used.map((asset) => cache.loadImage(asset.url)));
    const others = photos("other", 30);
    await Promise.all(others.map((asset) => cache.loadImage(asset.url)));

    expect(kept(cache, used)).toBe(used.length);
  });

  it("knows every asset's URL for exports, library included", async () => {
    const library = photos("library", 2);
    await openEditor(library, []);
    const { prepareForRender } = await import("@/lib/export/prepare");
    vi.stubGlobal("requestAnimationFrame", (draw: () => void) => draw());
    created = 0;

    await prepareForRender(showing(library));
    expect(created).toBe(2);
  });

  it("keeps the photos of pages other than the one on screen", async () => {
    const used = photos("used", 2);
    const { cache, store } = await openEditor([], used);
    await Promise.all(used.map((asset) => cache.loadImage(asset.url)));
    expect(store.getState().addPage()).not.toBeNull();
    const others = photos("other", 30);
    await Promise.all(others.map((asset) => cache.loadImage(asset.url)));

    expect(kept(cache, used)).toBe(2);
  });

  it("lets a photo go once no page uses it", async () => {
    const used = photos("used", 2);
    const { cache, store } = await openEditor([], used);
    await Promise.all(used.map((asset) => cache.loadImage(asset.url)));
    store.getState().change((document) => ({
      ...document,
      elements: document.elements.slice(1),
    }));
    const others = photos("other", 30);
    await Promise.all(others.map((asset) => cache.loadImage(asset.url)));

    expect(
      used.map((asset) => Boolean(cache.getLoadedImage(asset.url)))
    ).toEqual([false, true]);
  });

  it("lets the design's photos go when the editor closes", async () => {
    const used = photos("used", 2);
    const { cache, close } = await openEditor([], used);
    await Promise.all(used.map((asset) => cache.loadImage(asset.url)));
    close();
    const others = photos("other", 30);
    await Promise.all(others.map((asset) => cache.loadImage(asset.url)));

    expect(kept(cache, used)).toBe(0);
  });

  it("keeps a version preview's photos until it closes", async () => {
    const old = photos("old", 2);
    const { cache, images } = await openEditor([], []);
    await Promise.all(old.map((asset) => cache.loadImage(asset.url)));
    const release = images.holdImages("version:v1", [showing(old)], old);
    const others = photos("other", 30);
    await Promise.all(others.map((asset) => cache.loadImage(asset.url)));
    expect(kept(cache, old)).toBe(2);

    release();
    const later = photos("later", CLOSED_DESIGN_IMAGES);
    await Promise.all(later.map((asset) => cache.loadImage(asset.url)));
    expect(kept(cache, old)).toBe(0);
  });

  it("keeps the photos on a version preview's mockups", async () => {
    const old = photos("old", 2);
    const { cache, images } = await openEditor([], []);
    await Promise.all(old.map((asset) => cache.loadImage(asset.url)));
    const release = images.holdImages("version:v1", [onDevices(old)], old);
    const others = photos("other", 30);
    await Promise.all(others.map((asset) => cache.loadImage(asset.url)));
    expect(kept(cache, old)).toBe(2);
    release();
  });
});
