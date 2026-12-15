import { describe, expect, it } from "vitest";

import { applyHomography, screenHomography } from "@/lib/mockups/homography";

const RECT = [
  { x: 10, y: 20 },
  { x: 110, y: 20 },
  { x: 110, y: 220 },
  { x: 10, y: 220 },
] as const;

const ANGLED = [
  { x: 20, y: 10 },
  { x: 80, y: 30 },
  { x: 70, y: 90 },
  { x: 10, y: 70 },
] as const;

const UNIT = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 1],
] as const;

describe("homography", () => {
  it("maps the unit square onto a rectangle and back", () => {
    const { forward, inverse } = screenHomography(RECT);
    for (const [index, [u, v]] of UNIT.entries()) {
      const point = applyHomography(forward, u, v);
      expect(point.x).toBeCloseTo(RECT[index].x, 4);
      expect(point.y).toBeCloseTo(RECT[index].y, 4);
      const back = applyHomography(inverse, point.x, point.y);
      expect(back.x).toBeCloseTo(u, 4);
      expect(back.y).toBeCloseTo(v, 4);
    }
    const center = applyHomography(forward, 0.5, 0.5);
    expect(center.x).toBeCloseTo(60, 4);
    expect(center.y).toBeCloseTo(120, 4);
  });

  it("sends a point beside an angled quad outside the screen", () => {
    const { inverse } = screenHomography(ANGLED);
    const outside = applyHomography(inverse, 0, 0);
    const onScreen =
      outside.x >= 0 && outside.x <= 1 && outside.y >= 0 && outside.y <= 1;
    expect(onScreen).toBe(false);
  });

  it("round-trips interior points of an angled quad", () => {
    const { forward, inverse } = screenHomography(ANGLED);
    for (const [u, v] of [
      [0.25, 0.25],
      [0.5, 0.8],
      [0.9, 0.1],
    ] as const) {
      const point = applyHomography(forward, u, v);
      const back = applyHomography(inverse, point.x, point.y);
      expect(back.x).toBeCloseTo(u, 4);
      expect(back.y).toBeCloseTo(v, 4);
    }
  });
});
