import { afterEach, describe, expect, it, vi } from "vitest";

import { effectRgba } from "@/lib/photo-effects/color";

const MANY = 5000;

const getImageData = vi.fn(() => ({
  data: new Uint8ClampedArray([10, 20, 30, 255]),
}));

vi.stubGlobal("document", {
  createElement: () => ({
    getContext: () => ({ fillRect: () => null, getImageData }),
  }),
});

describe("effectRgba", () => {
  afterEach(() => {
    getImageData.mockClear();
  });

  it("reads hex without a canvas", () => {
    expect(effectRgba("#ff0000")).toEqual([255, 0, 0, 255]);
    expect(getImageData).not.toHaveBeenCalled();
  });

  it("reads another CSS colour once while it's in use", () => {
    effectRgba("rebeccapurple");
    expect(effectRgba("rebeccapurple")).toEqual([10, 20, 30, 255]);
    expect(getImageData).toHaveBeenCalledTimes(1);
  });

  // Plan 06: every CSS colour read was kept for the life of the tab
  it("forgets the colours it read longest ago", () => {
    for (let index = 0; index < MANY; index += 1) {
      effectRgba(`rgb(${index % 256} ${Math.floor(index / 256)} 0)`);
    }
    getImageData.mockClear();
    effectRgba("rgb(0 0 0)");
    expect(getImageData).toHaveBeenCalledTimes(1);
  });
});
