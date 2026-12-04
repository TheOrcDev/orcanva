import { describe, expect, it } from "vitest";

import { distance, midpoint, pagePointAt, panToPin } from "./viewport";

const page = { height: 720, width: 1280 };
const viewport = { height: 600, width: 400 };

// Where the page's top-left corner lands for a pan and zoom, as the
// workspace draws it
const originFor = (pan: { x: number; y: number }, zoom: number) => ({
  x: (viewport.width - page.width * zoom) / 2 + pan.x,
  y: (viewport.height - page.height * zoom) / 2 + pan.y,
});

describe("panToPin", () => {
  it("is no pan when the page's centre sits at the viewport's centre", () => {
    expect(
      panToPin({ x: 640, y: 360 }, { x: 200, y: 300 }, 0.25, page, viewport)
    ).toEqual({ x: 0, y: 0 });
  });

  it("keeps the page point under the screen point at any zoom", () => {
    const pagePoint = { x: 100, y: 50 };
    const screenPoint = { x: 30, y: 420 };
    for (const zoom of [0.1, 0.5, 1, 3]) {
      const origin = originFor(
        panToPin(pagePoint, screenPoint, zoom, page, viewport),
        zoom
      );
      const back = pagePointAt(screenPoint, origin, zoom);
      expect(back.x).toBeCloseTo(pagePoint.x);
      expect(back.y).toBeCloseTo(pagePoint.y);
    }
  });

  it("follows a finger: moving the screen point moves the pan as much", () => {
    const pagePoint = { x: 200, y: 200 };
    const before = panToPin(pagePoint, { x: 100, y: 100 }, 0.5, page, viewport);
    const after = panToPin(pagePoint, { x: 130, y: 80 }, 0.5, page, viewport);
    expect(after.x - before.x).toBeCloseTo(30);
    expect(after.y - before.y).toBeCloseTo(-20);
  });
});

describe("pinch helpers", () => {
  it("finds the midpoint and distance between two fingers", () => {
    expect(midpoint({ x: 0, y: 0 }, { x: 30, y: 40 })).toEqual({
      x: 15,
      y: 20,
    });
    expect(distance({ x: 0, y: 0 }, { x: 30, y: 40 })).toBe(50);
  });
});
