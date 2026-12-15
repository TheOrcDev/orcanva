import { describe, expect, it, vi } from "vitest";

import type { DeviceMockup } from "@/lib/mockups/catalog";
import type { Pixels } from "@/lib/mockups/compose";
import { EMPTY_SCREEN } from "@/lib/mockups/shader";

// The browser loads this module (render-cpu.ts), so it mustn't reach sharp
vi.mock("sharp", () => {
  throw new Error("compose.ts must not load sharp");
});

const SIDE = 4;

const DEVICE: Pick<DeviceMockup, "corners" | "screenAspect" | "size"> = {
  corners: [
    { x: 0, y: 0 },
    { x: SIDE, y: 0 },
    { x: SIDE, y: SIDE },
    { x: 0, y: SIDE },
  ],
  screenAspect: 1,
  size: { height: SIDE, width: SIDE },
};

const pixels = (
  width: number,
  height: number,
  colour: (x: number, y: number) => number[]
): Pixels => {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      data.set(colour(x, y), (y * width + x) * 4);
    }
  }
  return { data, height, width };
};

const BLACK = [0, 0, 0, 255];
const LAYERS = {
  base: pixels(SIDE, SIDE, () => BLACK),
  mask: pixels(SIDE, SIDE, () => BLACK),
  overlay: pixels(SIDE, SIDE, () => [0, 0, 0, 0]),
};

describe("composeMockupInto", () => {
  it("composites into a canvas's bytes without sharp", async () => {
    const { composeMockupInto } = await import("@/lib/mockups/compose");
    const out = new Uint8ClampedArray(SIDE * SIDE * 4);
    const green = pixels(2, 2, () => [0, 255, 0, 255]);
    composeMockupInto(DEVICE, LAYERS, green, null, out);
    expect([...out.subarray(0, 4)]).toEqual([0, 255, 0, 255]);

    composeMockupInto(DEVICE, LAYERS, null, null, out);
    expect([...out.subarray(0, 4)]).toEqual([
      EMPTY_SCREEN.r,
      EMPTY_SCREEN.g,
      EMPTY_SCREEN.b,
      255,
    ]);
  });

  it("refuses an output that isn't the device's size", async () => {
    const { composeMockupInto } = await import("@/lib/mockups/compose");
    expect(() =>
      composeMockupInto(DEVICE, LAYERS, null, null, new Uint8ClampedArray(4))
    ).toThrow(RangeError);
  });
});

describe("fittedPhotoSize", () => {
  it("keeps a photo no larger than the screen, and shrinks a larger one to it", async () => {
    const { fittedPhotoSize } = await import("@/lib/mockups/compose");
    expect(fittedPhotoSize(DEVICE, { height: 4, width: 8 }, null)).toBeNull();
    expect(fittedPhotoSize(DEVICE, { height: 64, width: 64 }, null)).toEqual({
      height: SIDE,
      width: SIDE,
    });
    // A quarter shown covers the screen at four times the size
    expect(
      fittedPhotoSize(
        DEVICE,
        { height: 64, width: 64 },
        { height: 0.25, width: 0.25, x: 0, y: 0 }
      )
    ).toEqual({ height: 16, width: 16 });
  });
});
