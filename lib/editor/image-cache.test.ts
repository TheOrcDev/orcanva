import { beforeEach, describe, expect, it, vi } from "vitest";

import type { EditorAsset } from "@/lib/editor/store";

// Decoded images kept from designs that aren't open (lib/editor/image-cache.ts)
const CLOSED_DESIGN_IMAGES = 16;

// Node has no Image: a stand-in whose decode the test can hold or fail
let created: StandInImage[] = [];
let decodeWith: () => Promise<void> = () => Promise.resolve();

class StandInImage {
  decoding = "auto";
  src = "";

  constructor() {
    created.push(this);
  }

  decode() {
    return decodeWith.call(this);
  }
}
vi.stubGlobal("Image", StandInImage);

// The cache is module state, so each test starts from a fresh copy
const freshCache = async () => {
  vi.resetModules();
  return await import("@/lib/editor/image-cache");
};

const design = (name: string, photos: number): EditorAsset[] =>
  Array.from(
    { length: photos },
    (_, index) =>
      ({
        id: `${name}-${index}`,
        url: `/api/assets/${name}-${index}`,
      }) as EditorAsset
  );

beforeEach(() => {
  created = [];
  decodeWith = () => Promise.resolve();
});

describe("image cache", () => {
  it("keeps every image of the open design, however many", async () => {
    const cache = await freshCache();
    const photos = design("open", CLOSED_DESIGN_IMAGES * 3);
    cache.setAssetUrls(photos);
    await Promise.all(photos.map((photo) => cache.loadImage(photo.url)));

    for (const photo of photos) {
      expect(cache.getLoadedImage(photo.url)).toBeDefined();
    }
  });

  it("forgets decoded images of designs no longer open past the limit", async () => {
    const cache = await freshCache();
    const first = design("first", 20);
    cache.setAssetUrls(first);
    await Promise.all(first.map((photo) => cache.loadImage(photo.url)));
    for (const name of ["second", "third"]) {
      const next = design(name, 20);
      cache.setAssetUrls(next);
      // oxlint-disable-next-line no-await-in-loop -- one design after another
      await Promise.all(next.map((photo) => cache.loadImage(photo.url)));
    }

    const kept = [...first, ...design("second", 20)].filter((photo) =>
      cache.getLoadedImage(photo.url)
    );
    expect(kept).toHaveLength(CLOSED_DESIGN_IMAGES);
    // Returning to the first design decodes its photos again
    const before = created.length;
    await cache.loadImage(first[0]?.url ?? "");
    expect(created).toHaveLength(before + 1);
  });

  it("keeps the closed-design images used most recently", async () => {
    const cache = await freshCache();
    const first = design("first", 20);
    cache.setAssetUrls(first);
    await Promise.all(first.map((photo) => cache.loadImage(photo.url)));
    // The first photo is drawn again just before the design closes
    cache.getLoadedImage(first[0]?.url ?? "");
    cache.setAssetUrls(design("second", 1));

    const kept = first.map((photo) => Boolean(cache.getLoadedImage(photo.url)));
    // 20 closed images, 16 kept: photos 1 to 4 were used longest ago
    expect(kept).toEqual(first.map((_, index) => index === 0 || index > 4));
  });

  it("keeps a closed design's images while they fit under the limit", async () => {
    const cache = await freshCache();
    const first = design("first", 10);
    cache.setAssetUrls(first);
    await Promise.all(first.map((photo) => cache.loadImage(photo.url)));
    const second = design("second", 2);
    cache.setAssetUrls(second);
    await Promise.all(second.map((photo) => cache.loadImage(photo.url)));

    for (const photo of first) {
      expect(cache.getLoadedImage(photo.url)).toBeDefined();
    }
  });

  it("never drops a load still in flight", async () => {
    const cache = await freshCache();
    const held = Promise.withResolvers<undefined>();
    decodeWith = () => held.promise;
    const pending = cache.loadImage("/api/assets/slow");
    decodeWith = () => Promise.resolve();
    for (const name of ["second", "third", "fourth"]) {
      const next = design(name, 20);
      cache.setAssetUrls(next);
      // oxlint-disable-next-line no-await-in-loop -- one design after another
      await Promise.all(next.map((photo) => cache.loadImage(photo.url)));
    }

    expect(cache.loadImage("/api/assets/slow")).toBe(pending);
    held.resolve(undefined);
    await expect(pending).resolves.toBe(created[0]);
  });

  it("lets a failed load be tried again", async () => {
    const cache = await freshCache();
    decodeWith = () => Promise.reject(new Error("broken image"));
    await expect(cache.loadImage("/api/assets/broken")).rejects.toThrow(
      "broken image"
    );
    decodeWith = () => Promise.resolve();

    await expect(cache.loadImage("/api/assets/broken")).resolves.toBe(
      created[1]
    );
    expect(cache.getLoadedImage("/api/assets/broken")).toBe(created[1]);
  });
});
