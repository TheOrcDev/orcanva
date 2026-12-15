import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  createDocument,
  createImageElement,
  createMockupElement,
} from "@/lib/document/factories";
import { TEST_PHONE } from "@/lib/document/mockup-test-devices";
import type { DesignDocument } from "@/lib/document/schema";
import type { EditorAsset } from "@/lib/editor/store";

// Decoded images kept that nothing pins (lib/editor/image-cache.ts)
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

type Cache = Awaited<ReturnType<typeof freshCache>>;

// What the editor does when a design opens (lib/editor/editor-images.ts):
// knows its assets, and pins the photos its pages use
const openDesign = (cache: Cache, photos: readonly EditorAsset[]) => {
  cache.setAssetUrls(photos);
  cache.pinImages(
    "editor",
    photos.map((photo) => photo.url)
  );
};

beforeEach(() => {
  created = [];
  decodeWith = () => Promise.resolve();
});

describe("image cache", () => {
  it("keeps every image of the open design, however many", async () => {
    const cache = await freshCache();
    const photos = design("open", CLOSED_DESIGN_IMAGES * 3);
    openDesign(cache, photos);
    await Promise.all(photos.map((photo) => cache.loadImage(photo.url)));

    for (const photo of photos) {
      expect(cache.getLoadedImage(photo.url)).toBeDefined();
    }
  });

  it("forgets decoded images of designs no longer open past the limit", async () => {
    const cache = await freshCache();
    const first = design("first", 20);
    openDesign(cache, first);
    await Promise.all(first.map((photo) => cache.loadImage(photo.url)));
    for (const name of ["second", "third"]) {
      const next = design(name, 20);
      openDesign(cache, next);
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
    openDesign(cache, first);
    await Promise.all(first.map((photo) => cache.loadImage(photo.url)));
    // The first photo is drawn again just before the design closes
    cache.getLoadedImage(first[0]?.url ?? "");
    openDesign(cache, design("second", 1));

    const kept = first.map((photo) => Boolean(cache.getLoadedImage(photo.url)));
    // 20 closed images, 16 kept: photos 1 to 4 were used longest ago
    expect(kept).toEqual(first.map((_, index) => index === 0 || index > 4));
  });

  it("keeps a closed design's images while they fit under the limit", async () => {
    const cache = await freshCache();
    const first = design("first", 10);
    openDesign(cache, first);
    await Promise.all(first.map((photo) => cache.loadImage(photo.url)));
    const second = design("second", 2);
    openDesign(cache, second);
    await Promise.all(second.map((photo) => cache.loadImage(photo.url)));

    for (const photo of first) {
      expect(cache.getLoadedImage(photo.url)).toBeDefined();
    }
  });

  it("doesn't keep an image decoded just because its URL is known", async () => {
    const cache = await freshCache();
    // A signed-in viewer's editor knows their whole library, across designs
    const library = design("library", 40);
    cache.setAssetUrls(library);
    await Promise.all(library.map((photo) => cache.loadImage(photo.url)));

    const kept = library.filter((photo) => cache.getLoadedImage(photo.url));
    expect(kept).toHaveLength(CLOSED_DESIGN_IMAGES);
  });

  it("keeps a photo two owners pin when one of them lets go", async () => {
    const cache = await freshCache();
    const [shared, previewOnly] = design("version", 2).map(
      (photo) => photo.url
    );
    // The editor draws the shared photo; a version preview over it draws both
    cache.pinImages("editor", [shared ?? ""]);
    cache.pinImages("version:v1", [shared ?? "", previewOnly ?? ""]);
    await cache.loadImage(shared ?? "");
    await cache.loadImage(previewOnly ?? "");
    cache.unpinImages("version:v1");
    const later = design("later", CLOSED_DESIGN_IMAGES + 4);
    await Promise.all(later.map((photo) => cache.loadImage(photo.url)));

    expect(cache.getLoadedImage(shared ?? "")).toBeDefined();
    expect(cache.getLoadedImage(previewOnly ?? "")).toBeUndefined();
  });

  it("never drops a load still in flight", async () => {
    const cache = await freshCache();
    const held = Promise.withResolvers<undefined>();
    decodeWith = () => held.promise;
    const pending = cache.loadImage("/api/assets/slow");
    decodeWith = () => Promise.resolve();
    for (const name of ["second", "third", "fourth"]) {
      const next = design(name, 20);
      openDesign(cache, next);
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

// What a mounted node (useAssetImage) hears of its picture
const onScreen = (cache: Cache, url: string) => {
  const reports: (StandInImage | null)[] = [];
  const stop = cache.watchImage(url, (image) => {
    reports.push(image as unknown as StandInImage | null);
  });
  return { reports, stop };
};

// Lets the loads started so far settle
const settleLoads = async () => {
  const { promise, resolve } = Promise.withResolvers<undefined>();
  setImmediate(() => resolve(undefined));
  await promise;
};

describe("watching a picture", () => {
  it("shows a picture that failed once another load brings it", async () => {
    const cache = await freshCache();
    decodeWith = () => Promise.reject(new Error("offline"));
    const node = onScreen(cache, "/api/assets/flaky");
    await settleLoads();
    expect(node.reports).toEqual([null]);

    decodeWith = () => Promise.resolve();
    await cache.loadImage("/api/assets/flaky");

    expect(node.reports).toEqual([null, created[1]]);
    node.stop();
  });

  it("reports a picture once, however it arrives", async () => {
    const cache = await freshCache();
    const node = onScreen(cache, "/api/assets/photo");
    await settleLoads();
    await cache.loadImage("/api/assets/photo");

    expect(node.reports).toEqual([created[0]]);
    node.stop();
  });

  it("stops hearing a picture once stopped, keeping no listener", async () => {
    const cache = await freshCache();
    decodeWith = () => Promise.reject(new Error("offline"));
    const gone = onScreen(cache, "/api/assets/shared");
    const stays = onScreen(cache, "/api/assets/shared");
    await settleLoads();
    gone.stop();
    // Stopping twice (a re-run cleanup) changes nothing
    gone.stop();
    decodeWith = () => Promise.resolve();
    await cache.loadImage("/api/assets/shared");

    expect(gone.reports).toEqual([null]);
    expect(stays.reports).toEqual([null, created[1]]);
    stays.stop();
    expect(cache.watchedImageCount()).toBe(0);
  });
});

// The export's wait for pictures (lib/export/prepare.ts)
const IMAGE_PREPARE_TIMEOUT_MS = 60_000;

// A promise nothing ever settles
const stalled = () => Promise.withResolvers<undefined>().promise;

// A page showing these assets' photos
const showing = (...assetIds: string[]): DesignDocument => {
  const page = { height: 100, width: 100 };
  return {
    ...createDocument(page),
    elements: assetIds.map((id) =>
      createImageElement({ height: 10, id, name: id, width: 10 }, page)
    ),
  };
};

// prepareForRender's promise, and whether it has settled yet
const prepare = async (assetIds: string[]) => {
  const { prepareForRender } = await import("@/lib/export/prepare");
  let settled = false;
  const done = prepareForRender(showing(...assetIds));
  const watch = async () => {
    await done;
    settled = true;
  };
  watch().catch(() => null);
  return { done, settled: () => settled };
};

describe("image preparation for exports", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal("requestAnimationFrame", (draw: () => void) => {
      draw();
      return 0;
    });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("stops waiting for an asset lookup that stalls", async () => {
    const cache = await freshCache();
    cache.setAssetResolver(() => stalled());
    const preparing = await prepare(["stalled"]);
    await vi.advanceTimersByTimeAsync(IMAGE_PREPARE_TIMEOUT_MS - 1);
    expect(preparing.settled()).toBe(false);

    await vi.advanceTimersByTimeAsync(1);
    expect(preparing.settled()).toBe(true);
  });

  it("keeps waiting well past the mockups' wait for a slow picture", async () => {
    const cache = await freshCache();
    cache.setAssetUrls(design("big", 1));
    const download = Promise.withResolvers<undefined>();
    decodeWith = () => download.promise;
    const preparing = await prepare(["big-0"]);
    await vi.advanceTimersByTimeAsync(30_000);
    expect(preparing.settled()).toBe(false);

    download.resolve(undefined);
    await vi.advanceTimersByTimeAsync(0);
    expect(preparing.settled()).toBe(true);
  });

  it("stops waiting for a picture whose download stalls, without failing", async () => {
    const cache = await freshCache();
    cache.setAssetUrls(design("slow", 1));
    decodeWith = () => stalled();
    const preparing = await prepare(["slow-0"]);
    await vi.advanceTimersByTimeAsync(IMAGE_PREPARE_TIMEOUT_MS);

    expect(preparing.settled()).toBe(true);
    await expect(preparing.done).resolves.toBeUndefined();
  });

  it("tries a picture that failed again, and the node on screen shows it", async () => {
    const cache = await freshCache();
    cache.setAssetUrls(design("flaky", 1));
    decodeWith = () => Promise.reject(new Error("offline"));
    const node = onScreen(cache, "/api/assets/flaky-0");
    await vi.advanceTimersByTimeAsync(0);
    expect(node.reports).toEqual([null]);

    decodeWith = () => Promise.resolve();
    const preparing = await prepare(["flaky-0"]);
    await vi.advanceTimersByTimeAsync(0);

    expect(preparing.settled()).toBe(true);
    expect(created).toHaveLength(2);
    expect(node.reports).toEqual([null, created[1]]);
    node.stop();
  });

  it("waits for a lookup and a download that finish, leaving no timer", async () => {
    const cache = await freshCache();
    cache.setAssetResolver((ids) => {
      cache.setAssetUrls(design("fresh", ids.length));
      return Promise.resolve();
    });
    const preparing = await prepare(["fresh-0"]);
    await vi.advanceTimersByTimeAsync(0);

    expect(preparing.settled()).toBe(true);
    expect(created.map((image) => image.src)).toEqual(["/api/assets/fresh-0"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("doesn't wait on, look up or load the picture of an element at 0% opacity", async () => {
    const cache = await freshCache();
    const lookedUp: string[][] = [];
    cache.setAssetResolver((ids) => {
      lookedUp.push(ids);
      return stalled();
    });
    decodeWith = () => stalled();
    const page = { height: 100, width: 100 };
    const clear = { opacity: 0 };
    const document: DesignDocument = {
      ...createDocument(page),
      elements: [
        {
          ...createMockupElement(page, TEST_PHONE, "clear-mockup", page),
          ...clear,
        },
        {
          ...createImageElement(
            { height: 10, id: "clear-photo", name: "photo", width: 10 },
            page
          ),
          ...clear,
        },
      ],
    };
    const { prepareForRender } = await import("@/lib/export/prepare");
    let settled = false;
    const done = prepareForRender(document).then(() => {
      settled = true;
      return settled;
    });
    await vi.advanceTimersByTimeAsync(0);

    expect(settled).toBe(true);
    await done;
    expect(lookedUp).toEqual([]);
    expect(created).toEqual([]);
  });
});
