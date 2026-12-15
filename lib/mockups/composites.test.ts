import { describe, expect, it, vi } from "vitest";

import {
  createDocument,
  createMockupElement,
  createTextElement,
} from "@/lib/document/factories";
import { DEVICES } from "@/lib/mockups/catalog";
import {
  MAX_EXPORT_PIXEL_RATIO,
  compositeKey,
  createCompositeCache,
  mockupRasterScale,
  pageMockupTags,
  rasterSizeAt,
  screenPixelRatio,
} from "@/lib/mockups/composites";

interface Value {
  id: number;
  from: Value | undefined;
}

const cache = (maxIdle = 2) => {
  let made = 0;
  const disposed: Value[] = [];
  const idled: Value[] = [];
  const composites = createCompositeCache<Value>({
    create: (from) => {
      made += 1;
      return { from, id: made };
    },
    dispose: (value) => disposed.push(value),
    idle: (value) => idled.push(value),
    maxIdle,
  });
  return { composites, disposed, idled, made: () => made };
};

describe("createCompositeCache", () => {
  it("shares one value between holders of the same key", () => {
    const { composites, made } = cache();
    const first = composites.swap(null, "phone|1|cover|600x800");
    const second = composites.swap(null, "phone|1|cover|600x800");
    expect(first.fresh).toBe(true);
    expect(second).toEqual({ fresh: false, value: first.value });
    expect(made()).toBe(1);
    expect(composites.holders("phone|1|cover|600x800")).toBe(2);
    // Forty copies of a mockup hold one composite
    for (let copy = 0; copy < 38; copy += 1) {
      composites.swap(null, "phone|1|cover|600x800");
    }
    expect(made()).toBe(1);
    expect(composites.size).toBe(1);
  });

  it("keeps a value while anyone holds it, and idles it when the last lets go", () => {
    const { composites, disposed, idled } = cache();
    const { value } = composites.swap(null, "a");
    composites.swap(null, "a");
    composites.release("a");
    expect(idled).toEqual([]);
    composites.release("a");
    expect(idled).toEqual([value]);
    expect(composites.holders("a")).toBe(0);
    expect(disposed).toEqual([]);
    // Held again, it's the same pixels: nothing to draw
    expect(composites.swap(null, "a")).toEqual({ fresh: false, value });
    // A release past the last holder changes nothing
    composites.release("a");
    composites.release("a");
    expect(idled).toEqual([value, value]);
  });

  it("disposes the least recently idled value past the limit, never a held one", () => {
    const { composites, disposed } = cache(2);
    const a = composites.swap(null, "a").value;
    const b = composites.swap(null, "b").value;
    const c = composites.swap(null, "c").value;
    const held = composites.swap(null, "held").value;
    composites.release("a");
    composites.release("b");
    expect(disposed).toEqual([]);
    composites.release("c");
    expect(disposed).toEqual([a]);
    // Held again and let go, "b" is the newest idle one
    composites.swap(null, "b");
    composites.release("b");
    composites.swap(null, "d");
    composites.release("d");
    expect(disposed).toEqual([a, c]);
    expect(disposed).not.toContain(held);
    expect(composites.size).toBe(3);
    expect(composites.holders("held")).toBe(1);
    expect(b).toBeDefined();
  });

  it("redraws a value only one holder shows in place, so a crop drag allocates nothing", () => {
    const { composites, disposed, made } = cache();
    const { value } = composites.swap(null, "crop-1");
    const moved = composites.swap("crop-1", "crop-2");
    expect(moved).toEqual({ fresh: true, value });
    expect(made()).toBe(1);
    expect(composites.holders("crop-1")).toBe(0);
    expect(composites.size).toBe(1);
    expect(disposed).toEqual([]);
  });

  it("makes a new value, seeded from the old, when another holder still shows the old", () => {
    const { composites, made } = cache();
    const { value: shared } = composites.swap(null, "look");
    composites.swap(null, "look");
    const next = composites.swap("look", "edited");
    expect(next.fresh).toBe(true);
    expect(next.value).not.toBe(shared);
    expect(next.value.from).toBe(shared);
    expect(made()).toBe(2);
    expect(composites.holders("look")).toBe(1);
    expect(composites.holders("edited")).toBe(1);
  });

  it("joins a value another holder has, letting go of its own", () => {
    const { composites, idled } = cache();
    const { value: mine } = composites.swap(null, "mine");
    const { value: theirs } = composites.swap(null, "theirs");
    expect(composites.swap("mine", "theirs")).toEqual({
      fresh: false,
      value: theirs,
    });
    expect(idled).toEqual([mine]);
    expect(composites.holders("theirs")).toBe(2);
    // Swapping to what it holds already changes nothing
    expect(composites.swap("theirs", "theirs").fresh).toBe(false);
    expect(composites.holders("theirs")).toBe(2);
  });

  it("frees everything a mounted and unmounted editor held, past the idle few", () => {
    const { composites, disposed, made } = cache(2);
    const keys = Array.from({ length: 40 }, (_, index) => `look-${index}`);
    for (const key of keys) {
      composites.swap(null, key);
    }
    for (const key of keys) {
      composites.release(key);
    }
    expect(made()).toBe(40);
    expect(disposed).toHaveLength(38);
    expect(composites.size).toBe(2);
  });
});

describe("compositeKey", () => {
  const size = { height: 800, width: 600 };

  it("is the same for the same device, picture object, crop and size", () => {
    const photo = {};
    const crop = { height: 0.5, width: 0.5, x: 0.25, y: 0 };
    const look = { crop, deviceId: "phone", photo, size };
    expect(compositeKey(look)).toBe(
      compositeKey({ ...look, crop: { ...crop } })
    );
    expect(compositeKey(look)).not.toBe(compositeKey({ ...look, photo: {} }));
    expect(compositeKey(look)).not.toBe(compositeKey({ ...look, crop: null }));
    expect(compositeKey(look)).not.toBe(
      compositeKey({ ...look, deviceId: "laptop" })
    );
    expect(compositeKey(look)).not.toBe(
      compositeKey({ ...look, size: { height: 400, width: 300 } })
    );
  });

  it("ignores the crop of an empty screen", () => {
    const look = { crop: null, deviceId: "phone", photo: null, size };
    expect(compositeKey(look)).toBe(
      compositeKey({ ...look, crop: { height: 1, width: 0.5, x: 0, y: 0 } })
    );
  });
});

describe("mockup raster size", () => {
  const art = { height: 1600, width: 1200 };

  it("is no larger than the art", () => {
    expect(mockupRasterScale(art, { height: 1080, width: 810 }, 1)).toBe(1);
    expect(rasterSizeAt(art, 1)).toBe(art);
    // Zoomed far in on a dense screen
    expect(
      mockupRasterScale(
        art,
        { height: 400, width: 300 },
        screenPixelRatio(8, 2)
      )
    ).toBe(1);
  });

  it("shrinks a small mockup to what the largest download and the screen need", () => {
    // 100 design px wide: 400 px at the largest download's 4x
    const scale = mockupRasterScale(art, { height: 133.4, width: 100 }, 2);
    expect(scale).toBe(3 / 8);
    expect(rasterSizeAt(art, scale)).toEqual({ height: 600, width: 450 });
    // A 300 x 400 mockup needs the whole 1,200 x 1,600 art at 4x
    expect(mockupRasterScale(art, { height: 400, width: 300 }, 1)).toBe(1);
  });

  it("is never softer than the art allows at the largest download or on screen", () => {
    const zooms = [0.25, 0.5, 1, 2, 3, 8];
    for (let width = 10; width <= 1500; width += 37) {
      const drawn = { height: (width * 4) / 3, width };
      for (const zoom of zooms) {
        for (const density of [1, 2, 3, 4]) {
          const ratio = screenPixelRatio(zoom, density);
          const size = rasterSizeAt(art, mockupRasterScale(art, drawn, ratio));
          const needed = Math.max(MAX_EXPORT_PIXEL_RATIO, ratio);
          expect(size.width).toBeGreaterThanOrEqual(
            Math.min(art.width, Math.floor(drawn.width * needed))
          );
          expect(size.height).toBeGreaterThanOrEqual(
            Math.min(art.height, Math.floor(drawn.height * needed))
          );
          expect(size.width).toBeLessThanOrEqual(art.width);
        }
      }
    }
  });

  it("covers the downloads' largest pixel ratio", () => {
    // The download popover's 2x and the agent's download tool's 4x
    expect(MAX_EXPORT_PIXEL_RATIO).toBeGreaterThanOrEqual(4);
  });

  it("steps in eighths of the art, so small resizes and zooms share a size", () => {
    const sizes = new Set<number>();
    for (let width = 20; width <= 300; width += 1) {
      sizes.add(mockupRasterScale(art, { height: width, width }, 1));
    }
    expect(sizes.size).toBeLessThanOrEqual(8);
  });

  it("caps the screen's density", () => {
    expect(screenPixelRatio(1, 2)).toBe(2);
    expect(screenPixelRatio(2, 10)).toBe(6);
    expect(screenPixelRatio(1, 0)).toBe(1);
  });
});

describe("the editor's composites", () => {
  it("uses a refcounted cache (no unbounded per-key growth)", () => {
    const dispose = vi.fn();
    const composites = createCompositeCache({
      create: () => ({}),
      dispose,
      maxIdle: 1,
    });
    for (let index = 0; index < 1000; index += 1) {
      composites.swap(null, String(index));
      composites.release(String(index));
    }
    expect(composites.size).toBe(1);
    expect(dispose).toHaveBeenCalledTimes(999);
  });
});

describe("pageMockupTags", () => {
  const PAGE = { height: 720, width: 1280 };
  const [phone, laptop, tablet] = DEVICES;

  it("names a page's drawn mockups and their devices, and nothing for a page without", () => {
    if (!(phone && laptop && tablet)) {
      throw new Error("The catalog needs three devices");
    }
    const hidden = { ...createMockupElement(PAGE, laptop), visible: false };
    const clear = { ...createMockupElement(PAGE, tablet), opacity: 0 };
    const first = createMockupElement(PAGE, phone);
    const second = createMockupElement(PAGE, phone);
    const page = {
      ...createDocument(PAGE),
      elements: [
        createTextElement("heading", PAGE),
        first,
        second,
        hidden,
        clear,
      ],
    };
    expect([...pageMockupTags(page)].toSorted()).toEqual(
      [first.id, second.id, phone.id].toSorted()
    );
    // Another page's phone, still loading its picture, isn't this page's
    expect(pageMockupTags(page).has(hidden.id)).toBe(false);

    const textOnly = {
      ...createDocument(PAGE),
      elements: [createTextElement("heading", PAGE)],
    };
    expect(pageMockupTags(textOnly).size).toBe(0);
  });
});
