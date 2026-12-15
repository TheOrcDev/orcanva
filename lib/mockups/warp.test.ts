import { afterEach, expect, it, vi } from "vitest";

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
  const drawArrays = vi.fn();
  // Error flags the GPU will report, oldest first
  const errors: string[] = [];
  const getError = vi.fn(() => errors.shift() ?? "NO_ERROR");
  const gl = new Proxy(
    {
      // Named constants, so the calls read back by name
      LINEAR: "LINEAR",
      LINEAR_MIPMAP_LINEAR: "LINEAR_MIPMAP_LINEAR",
      NO_ERROR: "NO_ERROR",
      TEXTURE_MIN_FILTER: "TEXTURE_MIN_FILTER",
      deleteTexture,
      drawArrays,
      generateMipmap,
      getError,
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
    drawArrays,
    errors,
    generateMipmap,
    getError,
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

const FULL = { height: 1, width: 1, x: 0, y: 0 };

// A device and a photo on the GPU, as the viewport loads them
const load = (warp: MockupWarp, canvas: HTMLCanvasElement) => {
  const raster = { height: 1200, source: canvas, width: 640 };
  warp.setDevice(raster, raster, raster, DEFAULT_DEVICE.corners);
  warp.setPhoto({ height: 2532, source: canvas, width: 1170 });
};

// Node has no OffscreenCanvas; this one encodes whatever it was given
const stubOffscreenCanvas = () => {
  const created = vi.fn();
  vi.stubGlobal(
    "OffscreenCanvas",
    class {
      constructor() {
        created();
      }
      readonly context = { drawImage: () => null };
      readonly blob = new Blob(["png"]);
      getContext() {
        return this.context;
      }
      convertToBlob() {
        return Promise.resolve(this.blob);
      }
    }
  );
  return created;
};

afterEach(() => {
  vi.unstubAllGlobals();
});

it("refuses a replacement photo the GPU ran out of memory for", async () => {
  const { canvas, deleteTexture, drawArrays, errors } = createCanvas();
  const created = stubOffscreenCanvas();
  const warp = MockupWarp.create(canvas);
  load(warp, canvas);
  expect(warp.draw(FULL)).toBe(true);
  // The texture upload reports an error without throwing
  errors.push("OUT_OF_MEMORY");
  load(warp, canvas);
  expect(warp.draw(FULL)).toBe(false);
  expect(warp.ready).toBe(false);
  // The textures it left without pixels are deleted
  expect(deleteTexture).toHaveBeenCalledTimes(4);
  // Nothing draws or downloads the stale screen until new pictures arrive
  drawArrays.mockClear();
  expect(warp.draw(FULL)).toBe(false);
  await expect(warp.png(FULL)).resolves.toBeNull();
  expect(drawArrays).not.toHaveBeenCalled();
  expect(created).not.toHaveBeenCalled();
  warp.dispose();
  // Already gone, so not deleted twice
  expect(deleteTexture).toHaveBeenCalledTimes(4);
});

it("refuses uploads that a lost context swallowed", () => {
  const { canvas, loseContext } = createCanvas();
  const warp = MockupWarp.create(canvas);
  load(warp, canvas);
  loseContext();
  expect(warp.draw(FULL)).toBe(false);
  expect(warp.ready).toBe(false);
});

it("takes new pictures again after a failed upload", () => {
  const { canvas, errors } = createCanvas();
  const warp = MockupWarp.create(canvas);
  errors.push("OUT_OF_MEMORY", "INVALID_OPERATION");
  load(warp, canvas);
  expect(warp.draw(FULL)).toBe(false);
  // Every flag was cleared, so an old error doesn't fail the next pictures
  load(warp, canvas);
  expect(warp.draw(FULL)).toBe(true);
  expect(warp.ready).toBe(true);
  warp.dispose();
});

it("asks the GPU once per upload, not on every frame", () => {
  const { canvas, getError } = createCanvas();
  const warp = MockupWarp.create(canvas);
  load(warp, canvas);
  expect(warp.draw(FULL)).toBe(true);
  expect(warp.draw(FULL)).toBe(true);
  expect(warp.draw(FULL)).toBe(true);
  expect(getError).toHaveBeenCalledTimes(1);
  warp.dispose();
});

it("downloads nothing when the GPU fails the export's draw", async () => {
  const { canvas, errors } = createCanvas();
  const created = stubOffscreenCanvas();
  const warp = MockupWarp.create(canvas);
  load(warp, canvas);
  expect(warp.draw(FULL)).toBe(true);
  await expect(warp.png(FULL)).resolves.toBeInstanceOf(Blob);
  expect(created).toHaveBeenCalledTimes(1);
  errors.push("OUT_OF_MEMORY");
  await expect(warp.png(FULL)).resolves.toBeNull();
  expect(created).toHaveBeenCalledTimes(1);
  expect(warp.ready).toBe(false);
  warp.dispose();
});
