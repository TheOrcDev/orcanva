import { afterEach, describe, expect, it, vi } from "vitest";

import { canvasMeasurer } from "@/lib/text/canvas";

// More distinct fonts than the cache keeps: auto-fit and corner-scaling
// measure a new size at almost every step
const MANY = 5000;

const measureText = vi.fn(() => ({
  fontBoundingBoxAscent: 9,
  fontBoundingBoxDescent: 3,
}));

vi.stubGlobal("document", {
  createElement: () => ({ getContext: () => ({ font: "", measureText }) }),
  fonts: { check: () => true },
});

const style = (size: number) => ({
  font: `700 ${size}px Inter`,
  fontSize: size,
  letterSpacing: 0,
});

describe("canvasMeasurer.fontBox", () => {
  afterEach(() => {
    measureText.mockClear();
  });

  it("measures a font once while it's in use", () => {
    canvasMeasurer.fontBox(style(10));
    canvasMeasurer.fontBox(style(10));
    expect(canvasMeasurer.fontBox(style(10))).toEqual({
      ascent: 9,
      descent: 3,
    });
    expect(measureText).toHaveBeenCalledTimes(1);
  });

  // Plan 06: the cache kept every font it measured for the life of the tab
  // (14.82 MB more heap after 80,000 new sizes and colours, round 2 to 10)
  it("forgets the fonts it measured longest ago", () => {
    for (let index = 0; index < MANY; index += 1) {
      canvasMeasurer.fontBox(style(20 + index / 100));
    }
    measureText.mockClear();
    canvasMeasurer.fontBox(style(20));
    expect(measureText).toHaveBeenCalledTimes(1);
  });
});
