import { describe, expect, it } from "vitest";

import { MIN_CROP_FRACTION } from "@/lib/document/crop";
import {
  initialCrop,
  isOnScreen,
  panCrop,
  WHEEL_NOTCH,
  wheelFactor,
  zoomCropAt,
} from "@/lib/mockups/placement";

describe("placement", () => {
  it("covers the screen aspect from the middle", () => {
    expect(initialCrop({ height: 100, width: 200 }, 1)).toEqual({
      height: 1,
      width: 0.5,
      x: 0.25,
      y: 0,
    });
  });

  it("pans so the photo follows the pointer", () => {
    expect(
      panCrop({ height: 0.5, width: 0.5, x: 0.25, y: 0.25 }, 0.1, 0)
    ).toEqual({
      height: 0.5,
      width: 0.5,
      x: 0.2,
      y: 0.25,
    });
  });

  it("holds a pan on the photo", () => {
    const crop = { height: 1, width: 1, x: 0, y: 0 };
    expect(panCrop(crop, -0.2, 0)).toEqual(crop);
  });

  it("keeps the grabbed photo point under the pointer when zoomed", () => {
    const crop = { height: 0.4, width: 0.2, x: 0.4, y: 0.3 };
    const next = panCrop(crop, 0.1, -0.1);
    expect(next.x + 0.6 * next.width).toBeCloseTo(crop.x + 0.5 * crop.width);
    expect(next.y + 0.4 * next.height).toBeCloseTo(crop.y + 0.5 * crop.height);
  });

  it("preserves the crop proportions at both zoom limits", () => {
    const crop = { height: 1, width: 0.3, x: 0.35, y: 0 };
    for (const factor of [0.001, 2]) {
      const next = zoomCropAt(crop, 0.5, 0.5, factor);
      expect(next.width / next.height).toBeCloseTo(crop.width / crop.height);
    }
  });

  it("zooms around the pointer", () => {
    const zoomed = zoomCropAt(
      { height: 1, width: 1, x: 0, y: 0 },
      0.25,
      0.75,
      0.5
    );
    expect(zoomed.x + 0.25 * zoomed.width).toBeCloseTo(0.25);
    expect(zoomed.y + 0.75 * zoomed.height).toBeCloseTo(0.75);
    expect(zoomed.width).toBeCloseTo(0.5);
    expect(zoomed.height).toBeCloseTo(0.5);
  });

  it("refuses a crop smaller than the minimum", () => {
    const zoomed = zoomCropAt(
      { height: 1, width: 1, x: 0, y: 0 },
      0.5,
      0.5,
      0.001
    );
    expect(zoomed.width).toBeGreaterThanOrEqual(MIN_CROP_FRACTION);
    expect(zoomed.height).toBeGreaterThanOrEqual(MIN_CROP_FRACTION);
  });

  // A 4,000 x 50 panorama covering a phone's 0.5 screen shows 0.625% of its
  // width, under the minimum crop
  const panorama = initialCrop({ height: 50, width: 4000 }, 0.5);

  it("pans a crop thinner than the minimum without resizing it", () => {
    expect(panorama.width).toBeLessThan(MIN_CROP_FRACTION);
    const panned = panCrop(panorama, 0.5, 0);
    expect(panned.width).toBe(panorama.width);
    expect(panned.height).toBe(panorama.height);
    expect(panned.x).toBeCloseTo(panorama.x - 0.5 * panorama.width);
    expect(panCrop(panorama, -1000, 0)).toEqual({
      ...panorama,
      x: 1 - panorama.width,
    });
  });

  it("keeps a thin crop's proportions when zoomed either way", () => {
    for (const factor of [0.5, 2]) {
      const zoomed = zoomCropAt(panorama, 0.3, 0.7, factor);
      expect(zoomed.width / zoomed.height).toBeCloseTo(
        panorama.width / panorama.height,
        8
      );
      expect(zoomed.width).toBeCloseTo(panorama.width, 8);
    }
  });

  it("stops zooming in at the minimum, keeping the proportions", () => {
    const crop = { height: 0.04, width: 0.02, x: 0.5, y: 0.5 };
    const zoomed = zoomCropAt(crop, 0.5, 0.5, 0.01);
    expect(zoomed.width).toBeCloseTo(MIN_CROP_FRACTION);
    expect(zoomed.height).toBeCloseTo(2 * MIN_CROP_FRACTION);
  });

  it("knows when a point is on the screen", () => {
    expect(isOnScreen(0, 0, 1)).toBe(true);
    expect(isOnScreen(1, 1, 0.51)).toBe(true);
    expect(isOnScreen(-0.01, 0.5, 1)).toBe(false);
    expect(isOnScreen(0.5, 1.01, 1)).toBe(false);
    expect(isOnScreen(0.5, 0.5, 0.5)).toBe(false);
  });

  it("zooms a notch per wheel notch, and less for a trackpad's small steps", () => {
    expect(wheelFactor(-WHEEL_NOTCH)).toBeCloseTo(0.9);
    expect(wheelFactor(WHEEL_NOTCH)).toBeCloseTo(1 / 0.9);
    expect(wheelFactor(-10)).toBeGreaterThan(0.9);
    expect(wheelFactor(-10)).toBeLessThan(1);
    expect(wheelFactor(-1000)).toBeCloseTo(0.9);
    expect(wheelFactor(0)).toBe(1);
  });
});
