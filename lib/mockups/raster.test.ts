import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import sharp from "sharp";
import { afterAll, describe, expect, it } from "vitest";

import type { DeviceMockup } from "@/lib/mockups/catalog";
import {
  composeMockup,
  fitPhotoToScreen,
  renderMockupPng,
} from "@/lib/mockups/raster";
import type { Rgba } from "@/lib/mockups/raster";
import { EMPTY_SCREEN } from "@/lib/mockups/shader";

const SIDE = 4;

const RED = [255, 0, 0, 255];
const BLUE = [0, 0, 255, 255];
const BLACK = [0, 0, 0, 255];
const CLEAR = [0, 0, 0, 0];

// A screen that fills the whole 4×4 picture, so pixel (x, y) shows screen
// UV ((x + 0.5) / 4, (y + 0.5) / 4)
const DEVICE: DeviceMockup = {
  base: "/mockup-files/test/base.webp",
  corners: [
    { x: 0, y: 0 },
    { x: SIDE, y: 0 },
    { x: SIDE, y: SIDE },
    { x: 0, y: SIDE },
  ],
  id: "test",
  kind: "phone",
  label: "Test",
  mask: "/mockup-files/test/mask.webp",
  overlay: "/mockup-files/test/overlay.webp",
  preview: "/mockup-files/test/preview.webp",
  screenAspect: 1,
  size: { height: SIDE, width: SIDE },
};

const image = (
  width: number,
  height: number,
  colour: (x: number, y: number) => number[]
): Rgba => {
  const data = Buffer.alloc(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      data.set(colour(x, y), (y * width + x) * 4);
    }
  }
  return { data, height, width };
};

const pixel = ({ data, width }: Rgba, x: number, y: number) => [
  ...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4),
];

// An opaque black device whose screen hides its top-left pixel, under a
// half-white glare on its bottom-right one
const BASE = image(SIDE, SIDE, () => BLACK);
const MASK = image(SIDE, SIDE, (x, y) => (x === 0 && y === 0 ? CLEAR : BLACK));
const OVERLAY = image(SIDE, SIDE, (x, y) =>
  x === SIDE - 1 && y === SIDE - 1 ? [255, 255, 255, 128] : CLEAR
);
const encode = (raster: Rgba) =>
  sharp(raster.data, {
    raw: { channels: 4, height: raster.height, width: raster.width },
  });

// Twice as wide as the screen: red on the left half, blue on the right
const PHOTO = image(8, SIDE, (x) => (x < 4 ? RED : BLUE));

describe("composeMockup", () => {
  it("shows the cropped part of the photo through the mask, under the glare", () => {
    const left = composeMockup(DEVICE, BASE, MASK, OVERLAY, PHOTO, {
      height: 1,
      width: 0.5,
      x: 0,
      y: 0,
    });
    expect(pixel(left, 1, 1)).toEqual(RED);
    expect(pixel(left, 0, 0)).toEqual(BLACK);
    // Half-white over red
    expect(pixel(left, 3, 3)).toEqual([255, 128, 128, 255]);

    const right = composeMockup(DEVICE, BASE, MASK, OVERLAY, PHOTO, {
      height: 1,
      width: 0.5,
      x: 0.5,
      y: 0,
    });
    expect(pixel(right, 1, 1)).toEqual(BLUE);
  });

  it("covers the screen with the middle of the photo without a crop", () => {
    const cover = composeMockup(DEVICE, BASE, MASK, OVERLAY, PHOTO, null);
    expect(pixel(cover, 0, 1)).toEqual(RED);
    expect(pixel(cover, 3, 1)).toEqual(BLUE);
  });

  it("shows the empty screen without a photo", () => {
    const empty = composeMockup(DEVICE, BASE, MASK, OVERLAY, null, null);
    expect(pixel(empty, 1, 1)).toEqual([
      EMPTY_SCREEN.r,
      EMPTY_SCREEN.g,
      EMPTY_SCREEN.b,
      255,
    ]);
    expect(pixel(empty, 0, 0)).toEqual(BLACK);
  });
});

describe("fitPhotoToScreen", () => {
  it("keeps a photo whose shown part is no larger than the screen", async () => {
    const crop = { height: 1, width: 0.5, x: 0, y: 0 };
    expect(await fitPhotoToScreen(DEVICE, PHOTO, crop)).toBe(PHOTO);
  });

  it("averages detail finer than the screen's pixels, as a mip chain would", async () => {
    // One-pixel black and white stripes, 16 times the screen's size
    const stripes = image(SIDE * 16, SIDE * 16, (x) =>
      x % 2 === 0 ? BLACK : [255, 255, 255, 255]
    );
    const fitted = await fitPhotoToScreen(DEVICE, stripes, null);
    expect([fitted.width, fitted.height]).toEqual([SIDE, SIDE]);
    for (let y = 0; y < SIDE; y += 1) {
      for (let x = 0; x < SIDE; x += 1) {
        const [red] = pixel(fitted, x, y);
        expect(Math.abs(red - 128)).toBeLessThan(16);
      }
    }
  });

  it("keeps the shown part's detail when the crop zooms in", async () => {
    const big = image(SIDE * 16, SIDE * 16, () => RED);
    const crop = { height: 0.25, width: 0.25, x: 0, y: 0 };
    const fitted = await fitPhotoToScreen(DEVICE, big, crop);
    // The quarter shown covers the 4-pixel screen at 4 pixels
    expect([fitted.width, fitted.height]).toEqual([SIDE * 4, SIDE * 4]);
  });
});

describe("renderMockupPng", () => {
  const folders: string[] = [];

  afterAll(async () => {
    await Promise.all(
      folders.map((folder) => rm(folder, { force: true, recursive: true }))
    );
  });

  it("reads the device's files and draws the photo at the device's size", async () => {
    const root = await mkdtemp(path.join(tmpdir(), "mockup-raster-"));
    folders.push(root);
    await mkdir(path.join(root, "mockup-files/test"), { recursive: true });
    const layers: [string, Rgba][] = [
      [DEVICE.base, BASE],
      [DEVICE.mask, MASK],
      [DEVICE.overlay, OVERLAY],
    ];
    await Promise.all(
      layers.map(async ([file, raster]) =>
        writeFile(
          path.join(root, file),
          await encode(raster).webp({ lossless: true }).toBuffer()
        )
      )
    );
    const photo = await encode(PHOTO).png().toBuffer();
    const png = await renderMockupPng({
      crop: { height: 1, width: 0.5, x: 0.5, y: 0 },
      device: DEVICE,
      photo,
      readDeviceFile: (file) => readFile(path.join(root, file)),
    });
    const { data, info } = await sharp(png)
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(info.format).toBe("raw");
    expect([info.width, info.height, info.channels]).toEqual([SIDE, SIDE, 4]);
    const out = { data, height: info.height, width: info.width };
    expect(pixel(out, 1, 1)).toEqual(BLUE);
    expect(pixel(out, 0, 0)).toEqual(BLACK);
  });

  it("reads the device's files through a given reader", async () => {
    const files = new Map<string, Buffer>(
      await Promise.all(
        (
          [
            [DEVICE.base, BASE],
            [DEVICE.mask, MASK],
            [DEVICE.overlay, OVERLAY],
          ] as const
        ).map(
          async ([file, raster]) =>
            [file, await encode(raster).png().toBuffer()] as const
        )
      )
    );
    const read: string[] = [];
    const png = await renderMockupPng({
      crop: null,
      device: DEVICE,
      photo: null,
      readDeviceFile: (file) => {
        read.push(file);
        const bytes = files.get(file);
        return bytes
          ? Promise.resolve(bytes)
          : Promise.reject(new Error(`No ${file}`));
      },
    });
    expect(read.toSorted()).toEqual(
      [DEVICE.base, DEVICE.mask, DEVICE.overlay].toSorted()
    );
    const { data, info } = await sharp(png)
      .raw()
      .toBuffer({ resolveWithObject: true });
    const out = { data, height: info.height, width: info.width };
    expect(pixel(out, 1, 1)).toEqual([
      EMPTY_SCREEN.r,
      EMPTY_SCREEN.g,
      EMPTY_SCREEN.b,
      255,
    ]);
  });
});
