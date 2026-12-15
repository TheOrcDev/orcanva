import { expect, it, vi } from "vitest";

import { DEFAULT_DEVICE } from "@/lib/mockups/catalog";
import { MockupWarp } from "@/lib/mockups/warp";

// Record the WebGL boundary; shader output is verified in the browser.
const createCanvas = () => {
  let lost = false;
  const loseContext = vi.fn(() => {
    lost = true;
  });
  const uniformMatrix3fv = vi.fn();
  const deleteTexture = vi.fn();
  const generateMipmap = vi.fn();
  const texParameteri = vi.fn();
  const gl = new Proxy(
    {
      // Named constants, so the calls read back by name
      LINEAR: "LINEAR",
      LINEAR_MIPMAP_LINEAR: "LINEAR_MIPMAP_LINEAR",
      TEXTURE_MIN_FILTER: "TEXTURE_MIN_FILTER",
      deleteTexture,
      generateMipmap,
      getExtension: () => ({ loseContext }),
      getParameter: () => 4096,
      getProgramParameter: () => !lost,
      getShaderParameter: () => !lost,
      isContextLost: () => lost,
      texParameteri,
      uniformMatrix3fv,
    },
    {
      get: (target, key) => Reflect.get(target, key) ?? (() => ({})),
    }
  );
  const canvas = { getContext: () => gl } as unknown as HTMLCanvasElement;
  return {
    canvas,
    deleteTexture,
    generateMipmap,
    loseContext,
    texParameteri,
    uniformMatrix3fv,
  };
};

it("allows setup, cleanup, and setup again on the same canvas", () => {
  const { canvas, deleteTexture, loseContext } = createCanvas();
  const first = MockupWarp.create(canvas);
  first.dispose();
  const second = MockupWarp.create(canvas);
  expect(second.lost).toBe(false);
  expect(loseContext).not.toHaveBeenCalled();
  expect(deleteTexture).toHaveBeenCalledTimes(4);
  second.dispose();
});

it("uploads the homography in WebGL column-major order", () => {
  const { canvas, uniformMatrix3fv } = createCanvas();
  const warp = MockupWarp.create(canvas);
  const raster = { height: 1200, source: canvas, width: 640 };
  warp.setDevice(raster, raster, raster, DEFAULT_DEVICE.corners);
  warp.draw({ height: 1, width: 1, x: 0, y: 0 });
  const [[, transpose, matrix]] = uniformMatrix3fv.mock.calls;
  expect(transpose).toBe(false);
  expect(matrix).toBeInstanceOf(Float32Array);
  // Multiply as GLSL does: each consecutive group of three is a column.
  const expected = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ];
  for (const [index, { x, y }] of DEFAULT_DEVICE.corners.entries()) {
    const weight = matrix[2] * x + matrix[5] * y + matrix[8];
    expect((matrix[0] * x + matrix[3] * y + matrix[6]) / weight).toBeCloseTo(
      expected[index][0]
    );
    expect((matrix[1] * x + matrix[4] * y + matrix[7]) / weight).toBeCloseTo(
      expected[index][1]
    );
  }
  warp.dispose();
});

it("samples the photo through a mip chain, as the editor does", () => {
  const { canvas, generateMipmap, texParameteri } = createCanvas();
  const warp = MockupWarp.create(canvas);
  const minFilters = texParameteri.mock.calls
    .filter((call) => call.at(1) === "TEXTURE_MIN_FILTER")
    .map((call) => call.at(2));
  // Base, mask, photo (then mipmapped), overlay
  expect(minFilters).toEqual([
    "LINEAR",
    "LINEAR",
    "LINEAR",
    "LINEAR_MIPMAP_LINEAR",
    "LINEAR",
  ]);
  warp.setPhoto({ height: 2532, source: canvas, width: 1170 });
  expect(generateMipmap).toHaveBeenCalledTimes(1);
  warp.dispose();
});
