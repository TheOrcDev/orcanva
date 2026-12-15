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
const DEVICES = new Map([PHONE, OTHER].map((device) => [device.id, device]));

vi.mock("@/lib/mockups/catalog", () => ({
  findDevice: (id: string) => DEVICES.get(id),
}));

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
      [PHONE, OTHER].flatMap((device) =>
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

beforeEach(() => {
  vi.mocked(readDeviceLayers).mockClear();
  vi.mocked(renderMockupPng).mockClear();
  watch.peak = 0;
  watch.running = 0;
});

describe("renderPagePng's mockups", () => {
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

  it("shows an empty screen for a picture it can't read, without reading the device again", async () => {
    const document = createDocument(PAGE);
    document.elements = mockupRow(2, PHONE, 60, ASSET);
    const { read, reads } = countingReader(await deviceFiles());
    const png = await renderPagePng(
      document,
      new Map([
        [ASSET, { bytes: new Uint8Array([60, 104]), mimeType: "image/png" }],
      ]),
      read
    );
    expect([...reads.values()]).toEqual([1, 1, 1]);
    expect(renderMockupPng).toHaveBeenLastCalledWith(
      expect.objectContaining({ photo: null })
    );
    // The body is black; the screen is the empty grey, not the grey box
    expect(await pixelAt(png, 2, 2)).toEqual([0, 0, 0]);
    expect(await pixelAt(png, 30, 50)).not.toEqual(GREY);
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
});
