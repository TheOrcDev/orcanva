import { describe, expect, it } from "vitest";

import { TEST_PHONE } from "@/lib/document/mockup-test-devices";
import { DEVICES } from "@/lib/mockups/catalog";
import { screenHomography } from "@/lib/mockups/homography";
import { panCrop, zoomCropAt } from "@/lib/mockups/placement";
import {
  devicePixel,
  isOnScreenUv,
  screenCentre,
  screenHintLayout,
  screenQuad,
  screenUv,
  shownCrop,
  wheelPixels,
} from "@/lib/mockups/screen-point";

// TEST_PHONE is 600 × 1000 with its screen inset 100 px; drawn at half size
const BOX = { height: 500, width: 300 };

const ANGLED = {
  corners: [
    { x: 200, y: 100 },
    { x: 800, y: 300 },
    { x: 700, y: 900 },
    { x: 100, y: 700 },
  ],
  size: { height: 1000, width: 1000 },
} as const;

describe("screen points", () => {
  it("fits both lines of the picture hint inside tilted screens", () => {
    for (const device of DEVICES) {
      const box = device.bounds ?? device.size;
      const { inverse } = screenHomography(device.corners);
      const hint = screenHintLayout(device, box);
      expect(hint.fontSize).toBeGreaterThan(0);
      for (const x of [hint.x, hint.x + hint.width]) {
        for (const y of [hint.y, hint.y + hint.height]) {
          expect(
            isOnScreenUv(screenUv(device, inverse, box, { x, y })),
            device.id
          ).toBe(true);
        }
      }
    }
  });

  it("keeps the adjustment polygon inside each visible device", () => {
    for (const device of DEVICES) {
      const box = device.bounds ?? device.size;
      for (const point of screenQuad(device, box)) {
        expect(point.x).toBeGreaterThanOrEqual(0);
        expect(point.x).toBeLessThanOrEqual(box.width);
        expect(point.y).toBeGreaterThanOrEqual(0);
        expect(point.y).toBeLessThanOrEqual(box.height);
      }
    }
  });
  it("locates a screen relative to a tight, off-centre device box", () => {
    const device = {
      ...TEST_PHONE,
      bounds: { height: 920, width: 520, x: 60, y: 30 },
    };
    const box = { height: 460, width: 260 };
    const { forward, inverse } = screenHomography(device.corners);
    expect(screenQuad(device, box)[0]).toEqual({ x: 20, y: 35 });
    expect(screenCentre(device, forward, box)).toEqual({ x: 120, y: 235 });
    expect(screenUv(device, inverse, box, { x: 120, y: 235 })).toEqual({
      x: 0.5,
      y: 0.5,
    });
  });

  it("scales a point in the box to device pixels", () => {
    expect(devicePixel(TEST_PHONE, BOX, { x: 150, y: 250 })).toEqual({
      x: 300,
      y: 500,
    });
  });

  it("maps the screen's corners and middle in the box to UV", () => {
    const { inverse } = screenHomography(TEST_PHONE.corners);
    const cases = [
      [
        { x: 50, y: 50 },
        { x: 0, y: 0 },
      ],
      [
        { x: 250, y: 50 },
        { x: 1, y: 0 },
      ],
      [
        { x: 250, y: 450 },
        { x: 1, y: 1 },
      ],
      [
        { x: 150, y: 250 },
        { x: 0.5, y: 0.5 },
      ],
    ] as const;
    for (const [local, expected] of cases) {
      const uv = screenUv(TEST_PHONE, inverse, BOX, local);
      expect(uv.x).toBeCloseTo(expected.x, 6);
      expect(uv.y).toBeCloseTo(expected.y, 6);
    }
  });

  it("tells points on the screen from the bezel", () => {
    const { inverse } = screenHomography(TEST_PHONE.corners);
    expect(
      isOnScreenUv(screenUv(TEST_PHONE, inverse, BOX, { x: 150, y: 250 }))
    ).toBe(true);
    // In the 100 px border, outside the screen
    expect(
      isOnScreenUv(screenUv(TEST_PHONE, inverse, BOX, { x: 20, y: 250 }))
    ).toBe(false);
    expect(
      isOnScreenUv(screenUv(TEST_PHONE, inverse, BOX, { x: 150, y: 480 }))
    ).toBe(false);
  });

  it("follows an angled screen through the homography", () => {
    const { forward, inverse } = screenHomography(ANGLED.corners);
    const box = { height: 250, width: 250 };
    const quad = screenQuad(ANGLED, box);
    expect(quad).toEqual([
      { x: 50, y: 25 },
      { x: 200, y: 75 },
      { x: 175, y: 225 },
      { x: 25, y: 175 },
    ]);
    for (const [index, corner] of quad.entries()) {
      const uv = screenUv(ANGLED, inverse, box, corner);
      expect(uv.x).toBeCloseTo([0, 1, 1, 0][index] ?? -1, 6);
      expect(uv.y).toBeCloseTo([0, 0, 1, 1][index] ?? -1, 6);
    }
    const middle = screenCentre(ANGLED, forward, box);
    const back = screenUv(ANGLED, inverse, box, middle);
    expect(back.x).toBeCloseTo(0.5, 6);
    expect(back.y).toBeCloseTo(0.5, 6);
  });

  it("pans the picture with the pointer's UV change", () => {
    const { inverse } = screenHomography(TEST_PHONE.corners);
    const crop = { height: 0.5, width: 0.5, x: 0.25, y: 0.25 };
    const from = screenUv(TEST_PHONE, inverse, BOX, { x: 150, y: 250 });
    // A tenth of the screen's width to the right
    const to = screenUv(TEST_PHONE, inverse, BOX, { x: 170, y: 250 });
    const moved = panCrop(crop, to.x - from.x, to.y - from.y);
    expect(moved.x).toBeCloseTo(0.25 - 0.1 * 0.5, 6);
    expect(moved.y).toBeCloseTo(0.25, 6);
  });

  it("zooms around the pointer's place on the screen", () => {
    const { inverse } = screenHomography(TEST_PHONE.corners);
    const crop = { height: 1, width: 1, x: 0, y: 0 };
    const uv = screenUv(TEST_PHONE, inverse, BOX, { x: 100, y: 150 });
    const zoomed = zoomCropAt(crop, uv.x, uv.y, 0.5);
    // The picture point under the pointer stays under it
    expect(zoomed.x + uv.x * zoomed.width).toBeCloseTo(crop.x + uv.x, 6);
    expect(zoomed.y + uv.y * zoomed.height).toBeCloseTo(crop.y + uv.y, 6);
  });

  it("counts wheel lines and pages in pixels", () => {
    expect(wheelPixels(3, 0)).toBe(3);
    expect(wheelPixels(3, 1)).toBe(120);
    expect(wheelPixels(1, 2)).toBe(800);
  });

  it("falls back to a cover fit of the picture", () => {
    const crop = { height: 0.5, width: 0.5, x: 0, y: 0 };
    expect(shownCrop(crop, { height: 100, width: 100 }, 0.5)).toBe(crop);
    expect(shownCrop(null, { height: 100, width: 100 }, 0.5)).toEqual({
      height: 1,
      width: 0.5,
      x: 0.25,
      y: 0,
    });
  });
});
