// The page export's mockups with the real composite: what one export reads,
// decodes and draws. renderPagePng's layout is tested in server-png.test.ts.
import sharp from "sharp";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createDocument, createMockupElement } from "@/lib/document/factories";
import type { MockupElement } from "@/lib/document/schema";
import { renderPagePng } from "@/lib/export/server-png";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import { readDeviceLayers, renderMockupPng } from "@/lib/mockups/raster";

// A 60×100 phone whose screen is inset 10 px, small enough to composite
// fast. The second device shares nothing with it.
const phone = (id: string): DeviceMockup => ({
  base: `/mockup-files/${id}/base.webp`,
  corners: [
    { x: 10, y: 10 },
    { x: 50, y: 10 },
    { x: 50, y: 90 },
    { x: 10, y: 90 },
  ],
  id,
  kind: "phone",
  label: id,
  mask: `/mockup-files/${id}/mask.webp`,
  overlay: `/mockup-files/${id}/overlay.webp`,
  preview: `/mockup-files/${id}/preview.webp`,
  screenAspect: 0.5,
  size: { height: 100, width: 60 },
});
const PHONE = phone("small-phone");
const OTHER = phone("other-phone");
const PADDED = {
  ...phone("padded"),
  bounds: { height: 90, width: 48, x: 5, y: 4 },
};
const DEVICES = new Map(
  [PHONE, OTHER, PADDED].map((device) => [device.id, device])
);

vi.mock("@/lib/mockups/catalog", () => ({
  findDevice: (id: string) => DEVICES.get(id),
}));

// sharp, watched for the page's SVG: what renderPagePng rasterizes
const pageSvgs = vi.hoisted((): string[] => []);
vi.mock(import("sharp"), async (importOriginal) => {
  const original = await importOriginal();
  const real = original.default;
  const watched = (...args: Parameters<typeof real>) => {
    const [input] = args;
    if (Buffer.isBuffer(input) && input.subarray(0, 5).toString() === "<svg ") {
      pageSvgs.push(input.toString());
    }
    return real(...args);
  };
  return { default: Object.assign(watched, real) };
});

// The real raster, watched: how often layers are decoded and composites
// drawn, and how many composites run at once
const watch = vi.hoisted(() => ({ peak: 0, running: 0 }));
vi.mock(import("@/lib/mockups/raster"), async (importOriginal) => {
  const real = await importOriginal();
  return {
    ...real,
    readDeviceLayers: vi.fn(real.readDeviceLayers),
    renderMockupPng: vi.fn(
      async (options: Parameters<typeof real.renderMockupPng>[0]) => {
        watch.running += 1;
        watch.peak = Math.max(watch.peak, watch.running);
        try {
          return await real.renderMockupPng(options);
        } finally {
          watch.running -= 1;
        }
      }
    ),
  };
});

const solid = (size: { width: number; height: number }, rgba: number[]) =>
  sharp({
    create: {
      background: {
        alpha: rgba[3] / 255,
        b: rgba[2],
        g: rgba[1],
        r: rgba[0],
      },
      channels: 4,
      height: size.height,
      width: size.width,
    },
  })
    .png()
    .toBuffer();

// Black body, an opaque mask over all of it (the homography keeps the
// photo to the screen), no glare
const deviceFiles = async () =>
  new Map<string, Buffer>(
    await Promise.all(
      [PHONE, OTHER, PADDED].flatMap((device) =>
        (
          [
            [device.base, [0, 0, 0, 255]],
            [device.mask, [0, 0, 0, 255]],
            [device.overlay, [0, 0, 0, 0]],
          ] as const
        ).map(
          async ([file, rgba]) =>
            [file, await solid(device.size, [...rgba])] as const
        )
      )
    )
  );

// A reader that counts the reads of each file
const countingReader = (files: ReadonlyMap<string, Buffer>) => {
  const reads = new Map<string, number>();
  const read = (file: string) => {
    reads.set(file, (reads.get(file) ?? 0) + 1);
    const bytes = files.get(file);
    return bytes
      ? Promise.resolve(new Uint8Array(bytes))
      : Promise.reject(new Error(`No ${file}`));
  };
  return { read, reads };
};

const PAGE = { height: 400, width: 800 };

// `count` mockups of `device` in a row, each `width` wide in the art's
// proportions
const mockupRow = (
  count: number,
  device: DeviceMockup,
  width: number,
  assetId: string | null = null
): MockupElement[] =>
  Array.from({ length: count }, (_, index) => ({
    ...createMockupElement(PAGE, device, assetId),
    height: (width * device.size.height) / device.size.width,
    width,
    x: index * (width + 4),
    y: 0,
  }));

const layersSizes = () =>
  vi
    .mocked(renderMockupPng)
    .mock.calls.map(([{ layers }]) => [layers.base.width, layers.base.height]);

const pixelAt = async (png: Uint8Array, x: number, y: number) => {
  const { data, info } = await sharp(png)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const offset = (y * info.width + x) * info.channels;
  return [data[offset], data[offset + 1], data[offset + 2]];
};

const ASSET = "8a5b3f4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
const GREY = [229, 229, 229];

// How many times `part` is in `text`
const countOf = (text: string, part: string) => text.split(part).length - 1;

// Channels within 2 of `expected` (blending rounds)
const expectNear = (actual: number[], expected: number[]) => {
  expect(actual).toHaveLength(expected.length);
  for (const [index, value] of expected.entries()) {
    expect(Math.abs((actual[index] ?? Number.NaN) - value)).toBeLessThanOrEqual(
      2
    );
  }
};

beforeEach(() => {
  pageSvgs.length = 0;
  vi.mocked(readDeviceLayers).mockClear();
  vi.mocked(renderMockupPng).mockClear();
  watch.peak = 0;
  watch.running = 0;
});

describe("renderPagePng's mockups", () => {
  it.each([1, 0.5])(
    "draws only the device pixels at scale %s",
    async (scale) => {
      const document = createDocument(PAGE);
      const element = createMockupElement(PAGE, PADDED);
      const files = await deviceFiles();
      files.set(
        PADDED.base,
        await sharp(await solid(PADDED.bounds, [0, 0, 0, 255]))
          .extend({
            background: "#00000000",
            bottom: 6,
            left: 5,
            right: 7,
            top: 4,
          })
          .png()
          .toBuffer()
      );
      const { read } = countingReader(files);
      const width = PADDED.bounds.width * scale;
      const height = PADDED.bounds.height * scale;
      document.elements = [{ ...element, height, width, x: 30, y: 30 }];
      const png = await renderPagePng(document, new Map(), read);
      expect(await pixelAt(png, 28, 44)).toEqual([255, 255, 255]);
      // Downsampling blends the first pixels at the bezel with the margin.
      const topLeft = await pixelAt(png, 31, 31);
      const bottomRight = await pixelAt(png, 30 + width - 2, 30 + height - 2);
      expect(Math.max(...topLeft, ...bottomRight)).toBeLessThan(12);
      expect(await pixelAt(png, 30 + width + 1, 44)).toEqual([255, 255, 255]);
    }
  );

  it("reads a device's files once and draws identical mockups once", async () => {
    const document = createDocument(PAGE);
    document.elements = mockupRow(8, PHONE, 60);
    const { read, reads } = countingReader(await deviceFiles());
    const png = await renderPagePng(document, new Map(), read);
    expect(Object.fromEntries(reads)).toEqual({
      [PHONE.base]: 1,
      [PHONE.mask]: 1,
      [PHONE.overlay]: 1,
    });
    expect(readDeviceLayers).toHaveBeenCalledTimes(1);
    expect(renderMockupPng).toHaveBeenCalledTimes(1);
    // Every copy is drawn: the black body, not the grey box
    const corners = await Promise.all(
      document.elements.map((element) => pixelAt(png, element.x + 2, 2))
    );
    expect(corners).toEqual(document.elements.map(() => [0, 0, 0]));
  });

  it("puts a composite in the page's SVG once however many mockups show it", async () => {
    const photo = await solid({ height: 20, width: 10 }, [255, 0, 0, 255]);
    const [mockup] = mockupRow(1, PHONE, 60, ASSET);
    if (!mockup) {
      throw new Error("No mockup");
    }
    const document = createDocument(PAGE);
    // The same device, picture and crop at three sizes, turned and faded
    document.elements = [
      mockup,
      { ...mockup, height: 200, id: "twice", width: 120, x: 100 },
      { ...mockup, height: 50, id: "half", width: 30, x: 300 },
      { ...mockup, id: "turned", rotation: 90, x: 500 },
      { ...mockup, id: "faded", opacity: 0.5, x: 600 },
    ];
    const { read } = countingReader(await deviceFiles());
    const png = await renderPagePng(
      document,
      new Map([[ASSET, { bytes: photo, mimeType: "image/png" }]]),
      read
    );
    expect(renderMockupPng).toHaveBeenCalledTimes(1);
    const [svg = ""] = pageSvgs;
    expect(countOf(svg, "data:image/png;base64,")).toBe(1);
    expect(countOf(svg, "<use ")).toBe(5);
    // Each copy at its own size: the red screen inset by a black body
    expect(await pixelAt(png, 30, 50)).toEqual([255, 0, 0]);
    expect(await pixelAt(png, 5, 5)).toEqual([0, 0, 0]);
    expect(await pixelAt(png, 160, 100)).toEqual([255, 0, 0]);
    expect(await pixelAt(png, 105, 190)).toEqual([0, 0, 0]);
    // Twice as big, so its body is 20 px thick
    expect(await pixelAt(png, 115, 25)).toEqual([0, 0, 0]);
    expect(await pixelAt(png, 125, 25)).toEqual([255, 0, 0]);
    expect(await pixelAt(png, 315, 25)).toEqual([255, 0, 0]);
    expect(await pixelAt(png, 302, 2)).toEqual([0, 0, 0]);
    expect(await pixelAt(png, 302, 60)).toEqual([255, 255, 255]);
    // Turned 90° about its top-left corner: x 400..500, y 0..60
    expect(await pixelAt(png, 450, 30)).toEqual([255, 0, 0]);
    expect(await pixelAt(png, 495, 5)).toEqual([0, 0, 0]);
    expect(await pixelAt(png, 450, 80)).toEqual([255, 255, 255]);
    // Half see-through over the white page
    expectNear(await pixelAt(png, 630, 50), [255, 128, 128]);
    expectNear(await pixelAt(png, 605, 5), [128, 128, 128]);
  });

  it("draws one composite per device, picture and crop", async () => {
    const photo = await solid({ height: 20, width: 10 }, [255, 0, 0, 255]);
    const document = createDocument(PAGE);
    const cropped = mockupRow(2, PHONE, 60, ASSET).map((element) => ({
      ...element,
      crop: { height: 0.5, width: 0.5, x: 0, y: 0 },
      y: 150,
    }));
    document.elements = [
      ...mockupRow(3, PHONE, 60, ASSET),
      ...cropped,
      ...mockupRow(2, PHONE, 60).map((element) => ({ ...element, y: 280 })),
      ...mockupRow(2, OTHER, 60).map((element) => ({ ...element, x: 600 })),
    ];
    const { read, reads } = countingReader(await deviceFiles());
    const png = await renderPagePng(
      document,
      new Map([[ASSET, { bytes: photo, mimeType: "image/png" }]]),
      read
    );
    expect(renderMockupPng).toHaveBeenCalledTimes(4);
    expect(readDeviceLayers).toHaveBeenCalledTimes(2);
    expect([...reads.values()].every((count) => count === 1)).toBe(true);
    expect(reads.size).toBe(6);
    // The photo shows on the screen of the first row
    expect(await pixelAt(png, 30, 50)).toEqual([255, 0, 0]);
  });

  it(`never runs more than two composites at once`, async () => {
    const document = createDocument(PAGE);
    document.elements = mockupRow(10, PHONE, 60).map((element, index) => ({
      ...element,
      crop: { height: 0.5, width: 0.5, x: index / 20, y: 0 },
    }));
    const { read } = countingReader(await deviceFiles());
    await renderPagePng(document, new Map(), read);
    expect(renderMockupPng).toHaveBeenCalledTimes(10);
    expect(watch.peak).toBe(2);
  });

  it("composites a mockup drawn small at its drawn size", async () => {
    const document = createDocument(PAGE);
    document.elements = mockupRow(1, PHONE, 15);
    const { read } = countingReader(await deviceFiles());
    await renderPagePng(document, new Map(), read);
    expect(readDeviceLayers).toHaveBeenCalledWith(PHONE, read, {
      height: 25,
      width: 15,
    });
    expect(layersSizes()).toEqual([[15, 25]]);
  });

  it("never composites larger than the art", async () => {
    const document = createDocument(PAGE);
    document.elements = mockupRow(1, PHONE, 240);
    const { read } = countingReader(await deviceFiles());
    await renderPagePng(document, new Map(), read);
    expect(layersSizes()).toEqual([[60, 100]]);
  });

  it("decodes a device once at its largest use and shrinks it for the rest", async () => {
    const photo = await solid({ height: 20, width: 10 }, [255, 0, 0, 255]);
    const document = createDocument(PAGE);
    document.elements = [
      ...mockupRow(1, PHONE, 30),
      ...mockupRow(1, PHONE, 15, ASSET).map((element) => ({
        ...element,
        x: 100,
      })),
    ];
    const { read, reads } = countingReader(await deviceFiles());
    await renderPagePng(
      document,
      new Map([[ASSET, { bytes: photo, mimeType: "image/png" }]]),
      read
    );
    expect(readDeviceLayers).toHaveBeenCalledTimes(1);
    expect(readDeviceLayers).toHaveBeenCalledWith(PHONE, read, {
      height: 50,
      width: 30,
    });
    expect(layersSizes().toSorted()).toEqual([
      [15, 25],
      [30, 50],
    ]);
    expect([...reads.values()]).toEqual([1, 1, 1]);
  });

  it("draws the composite of copies at the size of the largest", async () => {
    const document = createDocument(PAGE);
    document.elements = [
      ...mockupRow(1, PHONE, 15),
      ...mockupRow(1, PHONE, 45).map((element) => ({ ...element, x: 100 })),
    ];
    const { read } = countingReader(await deviceFiles());
    await renderPagePng(document, new Map(), read);
    expect(layersSizes()).toEqual([[45, 75]]);
  });

  it("fails, naming the mockup, for a picture it can't decode, drawing nothing in its place", async () => {
    const document = createDocument(PAGE);
    document.elements = mockupRow(2, PHONE, 60, ASSET);
    const [first] = document.elements;
    const { read, reads } = countingReader(await deviceFiles());
    await expect(
      renderPagePng(
        document,
        new Map([
          [ASSET, { bytes: new Uint8Array([60, 104]), mimeType: "image/png" }],
        ]),
        read
      )
    ).rejects.toThrow(
      new RegExp(
        `^Mockup ${first?.id} \\("small-phone"\\) \\(and 1 more\\): its picture couldn't be decoded \\(.+\\)\\. Replace or remove the picture`,
        "u"
      )
    );
    expect([...reads.values()]).toEqual([1, 1, 1]);
    // Tried once with the picture, never again with an empty screen
    expect(renderMockupPng).toHaveBeenCalledTimes(1);
    expect(pageSvgs).toEqual([]);
  });

  it("fails for a mockup's picture when the device's files can't be read, starting no more composites", async () => {
    const photo = await solid({ height: 20, width: 10 }, [255, 0, 0, 255]);
    const document = createDocument(PAGE);
    // The broken device sorts first; the other's four composites never start
    const broken = phone("a-broken-phone");
    DEVICES.set(broken.id, broken);
    try {
      document.elements = [
        ...mockupRow(1, broken, 60, ASSET),
        ...mockupRow(4, OTHER, 60).map((element, index) => ({
          ...element,
          crop: { height: 0.5, width: 0.5, x: index / 10, y: 0 },
        })),
      ];
      const [first] = document.elements;
      const { read } = countingReader(await deviceFiles());
      await expect(
        renderPagePng(
          document,
          new Map([[ASSET, { bytes: photo, mimeType: "image/png" }]]),
          read
        )
      ).rejects.toThrow(
        `Mockup ${first?.id} ("a-broken-phone"): the a-broken-phone device art couldn't be read (No ${broken.base})`
      );
      // At most the one that started beside it ran
      expect(vi.mocked(renderMockupPng).mock.calls.length).toBeLessThanOrEqual(
        1
      );
      expect(watch.running).toBe(0);
      expect(pageSvgs).toEqual([]);
    } finally {
      DEVICES.delete(broken.id);
    }
  });

  it("draws grey boxes when a device's files can't be read, trying once", async () => {
    const document = createDocument(PAGE);
    document.elements = mockupRow(3, PHONE, 60);
    const { read, reads } = countingReader(new Map());
    const png = await renderPagePng(document, new Map(), read);
    expect([...reads.values()]).toEqual([1, 1, 1]);
    expect(renderMockupPng).not.toHaveBeenCalled();
    expect(await pixelAt(png, 2, 2)).toEqual(GREY);
    expect(await pixelAt(png, 66, 2)).toEqual(GREY);
  });

  it("skips a fully transparent mockup, even one whose picture is missing", async () => {
    const document = createDocument(PAGE);
    const [clear, shown] = mockupRow(2, PHONE, 60, ASSET);
    if (!(clear && shown)) {
      throw new Error("No mockups");
    }
    // `clear`'s picture is gone, but it draws nothing at 0% opacity; the
    // other one has no picture
    document.elements = [
      { ...clear, opacity: 0 },
      { ...shown, assetId: null },
    ];
    const { read } = countingReader(await deviceFiles());
    const png = await renderPagePng(document, new Map(), read);
    // Only the shown mockup is composited, and drawn
    expect(renderMockupPng).toHaveBeenCalledTimes(1);
    expect(await pixelAt(png, shown.x + 2, 2)).toEqual([0, 0, 0]);
    expect(await pixelAt(png, clear.x + 2, 2)).not.toEqual([0, 0, 0]);
  });
});
