import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

import {
  createBoxElement,
  createDocument,
  createImageElement,
  createMockupElement,
} from "@/lib/document/factories";
import { TEST_PHONE } from "@/lib/document/mockup-test-devices";
import { pngSize } from "@/lib/export/png-size";
import { renderPagePng } from "@/lib/export/server-png";
import {
  mockupRasterSize,
  readDeviceLayers,
  renderMockupPng,
  UnreadablePictureError,
} from "@/lib/mockups/raster";
import type { DeviceLayers } from "@/lib/mockups/raster";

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

vi.mock("@/lib/mockups/catalog", () => ({
  findDevice: (id: string) => (id === TEST_PHONE.id ? TEST_PHONE : undefined),
}));

// The device drawing itself is tested in lib/mockups and
// server-png-mockups.test.ts; here it's solid red, and the layers are
// never read
const LAYER = { data: Buffer.alloc(0), height: 1000, width: 600 };
const LAYERS: DeviceLayers = { base: LAYER, mask: LAYER, overlay: LAYER };
vi.mock(import("@/lib/mockups/raster"), async (importOriginal) => ({
  ...(await importOriginal()),
  readDeviceLayers: vi.fn(() => Promise.resolve(LAYERS)),
  renderMockupPng: vi.fn(() =>
    sharp({
      create: {
        background: "#ff0000",
        channels: 4,
        height: 1000,
        width: 600,
      },
    })
      .png()
      .toBuffer()
  ),
  resizeLayers: vi.fn((layers: DeviceLayers) => Promise.resolve(layers)),
}));

const RED = [255, 0, 0];

const ASSET = "8a5b3f4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";

// readDeviceLayers is mocked, so the device files are never read
const readNothing = () => Promise.resolve(new Uint8Array());

// A page with one red 100x20 box at (200, 100), turned by `rotation`
const turnedBox = (rotation: number) => {
  const page = { height: 800, width: 800 };
  const document = createDocument(page);
  document.elements = [
    {
      ...createBoxElement("rect", page),
      fill: "#ff0000",
      height: 20,
      rotation,
      width: 100,
      x: 200,
      y: 100,
    },
  ];
  return document;
};

const pixelAt = async (png: Uint8Array, x: number, y: number) => {
  const { data, info } = await sharp(png)
    .raw()
    .toBuffer({ resolveWithObject: true });
  const offset = (y * info.width + x) * info.channels;
  return [data[offset], data[offset + 1], data[offset + 2]];
};

describe("renderPagePng", () => {
  it("renders a page at its exact pixel size", async () => {
    const document = createDocument({ height: 720, width: 1280 });
    document.elements = [
      createBoxElement("rect", { height: 720, width: 1280 }),
    ];
    const png = await renderPagePng(document);
    expect(pngSize(png)).toEqual({ height: 720, width: 1280 });
  });

  it("keeps a custom size", async () => {
    const document = createDocument({ height: 1080, width: 1920 });
    const png = await renderPagePng(document);
    expect(pngSize(png)).toEqual({ height: 1080, width: 1920 });
  });

  it("draws a mockup with its picture over its box", async () => {
    const page = { height: 720, width: 1280 };
    const document = createDocument(page);
    const photo = { bytes: new Uint8Array([1, 2, 3]), mimeType: "image/png" };
    const assetId = "8a5b3f4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
    const mockup = createMockupElement(page, TEST_PHONE, assetId);
    document.elements = [mockup];
    const readDeviceFile = vi.fn(() => Promise.resolve(new Uint8Array()));
    const png = await renderPagePng(
      document,
      new Map([[assetId, photo]]),
      readDeviceFile
    );
    expect(readDeviceLayers).toHaveBeenCalledWith(
      TEST_PHONE,
      readDeviceFile,
      mockupRasterSize(TEST_PHONE.size, mockup)
    );
    expect(renderMockupPng).toHaveBeenCalledWith({
      crop: null,
      device: TEST_PHONE,
      layers: LAYERS,
      photo: Buffer.from(photo.bytes),
    });
    expect(await pixelAt(png, 640, 360)).toEqual([255, 0, 0]);
    // Outside the box is the page
    expect(await pixelAt(png, 10, 10)).toEqual([255, 255, 255]);
  });

  it("turns an element about its top-left corner, as the editor does", async () => {
    const flat = await renderPagePng(turnedBox(0));
    expect(await pixelAt(flat, 250, 110)).toEqual(RED);
    const turned = await renderPagePng(turnedBox(90));
    // 90° clockwise about (200, 100): x 180..200, y 100..200
    expect(await pixelAt(turned, 190, 150)).toEqual(RED);
    expect(await pixelAt(turned, 250, 110)).toEqual([255, 255, 255]);
  });

  it("fails, naming the mockup, for a picture it can't decode", async () => {
    vi.mocked(renderMockupPng).mockRejectedValueOnce(
      new UnreadablePictureError(
        new Error("Input buffer contains unsupported image format")
      )
    );
    const page = { height: 720, width: 1280 };
    const document = createDocument(page);
    const photo = { bytes: new Uint8Array([60, 104]), mimeType: "image/png" };
    const mockup = createMockupElement(page, TEST_PHONE, ASSET);
    document.elements = [mockup];
    await expect(
      renderPagePng(document, new Map([[ASSET, photo]]), readNothing)
    ).rejects.toThrow(
      `Mockup ${mockup.id} ("${TEST_PHONE.label}"): its picture couldn't be decoded (Input buffer contains unsupported image format)`
    );
  });

  it("fails, naming the mockup, for a picture that wasn't read", async () => {
    vi.mocked(renderMockupPng).mockClear();
    const page = { height: 720, width: 1280 };
    const document = createDocument(page);
    const mockup = {
      ...createMockupElement(page, TEST_PHONE, ASSET),
      name: "Hero phone",
    };
    document.elements = [mockup];
    await expect(
      renderPagePng(document, new Map(), readNothing)
    ).rejects.toThrow(
      `Mockup ${mockup.id} ("Hero phone"): its picture (asset ${ASSET}) couldn't be read`
    );
    expect(renderMockupPng).not.toHaveBeenCalled();
  });

  it("fails, naming the mockup, when the device's files can't be read for its picture", async () => {
    vi.mocked(readDeviceLayers).mockRejectedValueOnce(
      new Error("Couldn't load mockup-files/test/base.webp (404)")
    );
    const page = { height: 720, width: 1280 };
    const document = createDocument(page);
    const photo = { bytes: new Uint8Array([1, 2, 3]), mimeType: "image/png" };
    const mockup = createMockupElement(page, TEST_PHONE, ASSET);
    document.elements = [mockup, { ...mockup, id: "copy", x: 10 }];
    await expect(
      renderPagePng(document, new Map([[ASSET, photo]]), readNothing)
    ).rejects.toThrow(
      `Mockup ${mockup.id} ("${TEST_PHONE.label}") (and 1 more): the ${TEST_PHONE.label} device art couldn't be read (Couldn't load mockup-files/test/base.webp (404))`
    );
  });

  it("draws a grey box when the device's files can't be read for an empty mockup", async () => {
    vi.mocked(readDeviceLayers).mockRejectedValueOnce(new Error("ENOENT"));
    const page = { height: 720, width: 1280 };
    const document = createDocument(page);
    document.elements = [createMockupElement(page, TEST_PHONE)];
    const png = await renderPagePng(document, new Map(), readNothing);
    expect(await pixelAt(png, 640, 360)).toEqual([229, 229, 229]);
  });

  it("draws a grey box for a device it doesn't know, even with a picture it can't read", async () => {
    const page = { height: 720, width: 1280 };
    const document = createDocument(page);
    document.elements = [
      { ...createMockupElement(page, TEST_PHONE, ASSET), deviceId: "tablet" },
    ];
    const png = await renderPagePng(document, new Map(), readNothing);
    expect(await pixelAt(png, 640, 360)).toEqual([229, 229, 229]);
  });

  it("draws a grey box for a device it doesn't know", async () => {
    const page = { height: 720, width: 1280 };
    const document = createDocument(page);
    document.elements = [
      { ...createMockupElement(page, TEST_PHONE), deviceId: "tablet" },
    ];
    const png = await renderPagePng(document);
    expect(await pixelAt(png, 640, 360)).toEqual([229, 229, 229]);
  });

  it("draws a grey box when it has no way to read device files", async () => {
    vi.mocked(renderMockupPng).mockClear();
    const page = { height: 720, width: 1280 };
    const document = createDocument(page);
    document.elements = [createMockupElement(page, TEST_PHONE)];
    const png = await renderPagePng(document);
    expect(renderMockupPng).not.toHaveBeenCalled();
    expect(await pixelAt(png, 640, 360)).toEqual([229, 229, 229]);
  });

  it("puts a picture in the page's SVG once however many images show it", async () => {
    // 20×10: red on the left half, blue on the right
    const photo = await sharp({
      create: { background: "#ff0000", channels: 3, height: 10, width: 20 },
    })
      .composite([
        {
          input: {
            create: {
              background: "#0000ff",
              channels: 3,
              height: 10,
              width: 10,
            },
          },
          left: 10,
          top: 0,
        },
      ])
      .png()
      .toBuffer();
    const page = { height: 400, width: 800 };
    const asset = {
      height: 10,
      id: "8a5b3f4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
      width: 20,
    };
    const image = createImageElement(asset, page);
    const document = createDocument(page);
    document.elements = [
      { ...image, height: 50, width: 100, x: 0, y: 0 },
      { ...image, height: 100, id: "big", width: 200, x: 0, y: 100 },
      // The right half, stretched over the box
      {
        ...image,
        crop: { height: 1, width: 0.5, x: 0.5, y: 0 },
        height: 50,
        id: "cropped",
        width: 100,
        x: 300,
        y: 0,
      },
      {
        ...image,
        flipX: true,
        height: 50,
        id: "flipped",
        width: 100,
        x: 500,
        y: 0,
      },
      {
        ...image,
        height: 50,
        id: "turned",
        rotation: 90,
        width: 100,
        x: 700,
        y: 0,
      },
      {
        ...createBoxElement("rect", page),
        fill: "#000000",
        height: 20,
        width: 20,
        x: 300,
        y: 300,
      },
      {
        ...image,
        height: 50,
        id: "faded",
        opacity: 0.5,
        width: 100,
        x: 300,
        y: 280,
      },
    ];
    pageSvgs.length = 0;
    const png = await renderPagePng(
      document,
      new Map([[asset.id, { bytes: photo, mimeType: "image/png" }]])
    );
    const BLUE = [0, 0, 255];
    expect(await pixelAt(png, 25, 25)).toEqual(RED);
    expect(await pixelAt(png, 75, 25)).toEqual(BLUE);
    expect(await pixelAt(png, 90, 150)).toEqual(RED);
    expect(await pixelAt(png, 110, 150)).toEqual(BLUE);
    expect(await pixelAt(png, 305, 25)).toEqual(BLUE);
    expect(await pixelAt(png, 395, 25)).toEqual(BLUE);
    expect(await pixelAt(png, 525, 25)).toEqual(BLUE);
    expect(await pixelAt(png, 575, 25)).toEqual(RED);
    // Turned 90° about its top-left corner: x 650..700, y 0..100
    expect(await pixelAt(png, 675, 25)).toEqual(RED);
    expect(await pixelAt(png, 675, 75)).toEqual(BLUE);
    expect(await pixelAt(png, 725, 25)).toEqual([255, 255, 255]);
    // Half see-through over white, and over the black square
    const faded = await pixelAt(png, 310, 290);
    expect(faded.map((value) => Math.round(value / 8))).toEqual([32, 16, 16]);
    const overBlack = await pixelAt(png, 310, 310);
    expect(overBlack.map((value) => Math.round(value / 8))).toEqual([16, 0, 0]);
    const [svg = ""] = pageSvgs;
    expect(svg.split("data:image/png;base64,")).toHaveLength(2);
  });
});
