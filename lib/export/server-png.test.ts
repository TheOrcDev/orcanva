import sharp from "sharp";
import { describe, expect, it, vi } from "vitest";

import {
  createBoxElement,
  createDocument,
  createMockupElement,
} from "@/lib/document/factories";
import { TEST_PHONE } from "@/lib/document/mockup-test-devices";
import { pngSize } from "@/lib/export/png-size";
import { renderPagePng } from "@/lib/export/server-png";
import {
  mockupRasterSize,
  readDeviceLayers,
  renderMockupPng,
} from "@/lib/mockups/raster";
import type { DeviceLayers } from "@/lib/mockups/raster";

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

  it("shows an empty screen for a picture it can't read", async () => {
    vi.mocked(renderMockupPng).mockRejectedValueOnce(
      new Error("Input buffer contains unsupported image format")
    );
    const page = { height: 720, width: 1280 };
    const document = createDocument(page);
    const photo = { bytes: new Uint8Array([60, 104]), mimeType: "image/png" };
    const assetId = "8a5b3f4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
    document.elements = [createMockupElement(page, TEST_PHONE, assetId)];
    const png = await renderPagePng(
      document,
      new Map([[assetId, photo]]),
      readNothing
    );
    expect(renderMockupPng).toHaveBeenLastCalledWith(
      expect.objectContaining({ photo: null })
    );
    expect(await pixelAt(png, 640, 360)).toEqual(RED);
  });

  it("draws a grey box when the device's files can't be read", async () => {
    vi.mocked(renderMockupPng)
      .mockRejectedValueOnce(new Error("ENOENT"))
      .mockRejectedValueOnce(new Error("ENOENT"));
    const page = { height: 720, width: 1280 };
    const document = createDocument(page);
    const photo = { bytes: new Uint8Array([1, 2, 3]), mimeType: "image/png" };
    const assetId = "8a5b3f4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b";
    document.elements = [createMockupElement(page, TEST_PHONE, assetId)];
    const png = await renderPagePng(
      document,
      new Map([[assetId, photo]]),
      readNothing
    );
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
});
