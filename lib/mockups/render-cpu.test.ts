import { describe, expect, it, vi } from "vitest";

import type { DeviceMockup } from "@/lib/mockups/catalog";
import { composeMockupInto } from "@/lib/mockups/compose";
import type { Pixels } from "@/lib/mockups/compose";
import { DEVICE_MESSAGE, GPU_MESSAGE } from "@/lib/mockups/messages";
import type { MockupSources } from "@/lib/mockups/render";
import { renderMockupOnCpu } from "@/lib/mockups/render-cpu";
import { EMPTY_SCREEN } from "@/lib/mockups/shader";

// The CPU path in the editor: the 2D canvases are fakes that hand back each
// picture's pixels at the size it's drawn, so the composite itself runs as
// it does in the browser.

const SIDE = 4;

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

const RED = [255, 0, 0, 255];
const BLUE = [0, 0, 255, 255];
const BLACK = [0, 0, 0, 255];
const CLEAR = [0, 0, 0, 0];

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

const BASE = pixels(SIDE, SIDE, () => BLACK);
const MASK = pixels(SIDE, SIDE, (x, y) => (x === 0 && y === 0 ? CLEAR : BLACK));
const OVERLAY = pixels(SIDE, SIDE, (x, y) =>
  x === SIDE - 1 && y === SIDE - 1 ? [255, 255, 255, 128] : CLEAR
);
// Twice as wide as the screen: red on the left half, blue on the right
const PHOTO = pixels(8, SIDE, (x) => (x < 4 ? RED : BLUE));

// A picture the fake canvas can "decode": its pixels at its own size
interface FakePicture {
  pixels: Pixels;
}

const layer = (source: Pixels) =>
  ({
    height: source.height,
    pixels: source,
    width: source.width,
  }) as unknown as ImageBitmap;

const photo = (source: Pixels) =>
  ({
    naturalHeight: source.height,
    naturalWidth: source.width,
    pixels: source,
  }) as unknown as HTMLImageElement;

// A scratch canvas whose getImageData returns the last picture drawn, at
// the size it was drawn (only its own size is supported here)
const scratchCanvas = () => {
  let drawn: FakePicture | null = null;
  const canvas = { getContext: () => null as unknown, height: 0, width: 0 };
  const context = {
    canvas,
    drawImage: (image: FakePicture, _x: number, _y: number, w: number) => {
      expect(w).toBe(image.pixels.width);
      drawn = image;
    },
    getImageData: () => {
      if (!drawn) {
        throw new Error("Nothing drawn");
      }
      return drawn.pixels;
    },
    imageSmoothingEnabled: false,
    imageSmoothingQuality: "low",
  };
  canvas.getContext = () => context;
  return canvas as unknown as HTMLCanvasElement;
};

const outputCanvas = () => {
  const put: ImageData[] = [];
  const context = {
    createImageData: (width: number, height: number) => ({
      data: new Uint8ClampedArray(width * height * 4),
      height,
      width,
    }),
    putImageData: (image: ImageData) => put.push(image),
  };
  const canvas = {
    getContext: () => context,
    height: 150,
    width: 300,
  } as unknown as HTMLCanvasElement;
  return { canvas, put };
};

const sources = (overrides: Partial<MockupSources> = {}): MockupSources => ({
  base: layer(BASE),
  crop: null,
  device: DEVICE,
  mask: layer(MASK),
  overlay: layer(OVERLAY),
  photo: null,
  ...overrides,
});

const pixelAt = ({ data, width }: Pixels, x: number, y: number) => [
  ...data.subarray((y * width + x) * 4, (y * width + x) * 4 + 4),
];

describe("renderMockupOnCpu", () => {
  it("draws the device with its cropped picture, as the server composites it", () => {
    const { canvas, put } = outputCanvas();
    const crop = { height: 1, width: 0.5, x: 0.5, y: 0 };
    renderMockupOnCpu(
      sources({ crop, photo: photo(PHOTO) }),
      canvas,
      DEVICE.size,
      scratchCanvas
    );
    expect([canvas.width, canvas.height]).toEqual([SIDE, SIDE]);
    expect(put).toHaveLength(1);
    const [image] = put;
    const expected = new Uint8ClampedArray(SIDE * SIDE * 4);
    composeMockupInto(
      DEVICE,
      { base: BASE, mask: MASK, overlay: OVERLAY },
      PHOTO,
      crop,
      expected
    );
    expect(image.data).toEqual(expected);
    // The right (blue) half on the screen, black where the mask hides it,
    // and the glare over the corner
    expect(pixelAt(image, 1, 1)).toEqual(BLUE);
    expect(pixelAt(image, 0, 0)).toEqual(BLACK);
    expect(pixelAt(image, 3, 3)).toEqual([128, 128, 255, 255]);
  });

  it("covers the screen with the picture without a crop, and shows the empty screen without one", () => {
    const covered = outputCanvas();
    renderMockupOnCpu(
      sources({ photo: photo(PHOTO) }),
      covered.canvas,
      DEVICE.size,
      scratchCanvas
    );
    expect(pixelAt(covered.put[0], 0, 1)).toEqual(RED);
    expect(pixelAt(covered.put[0], 3, 1)).toEqual(BLUE);

    const empty = outputCanvas();
    renderMockupOnCpu(sources(), empty.canvas, DEVICE.size, scratchCanvas);
    expect(pixelAt(empty.put[0], 1, 1)).toEqual([
      EMPTY_SCREEN.r,
      EMPTY_SCREEN.g,
      EMPTY_SCREEN.b,
      255,
    ]);
  });

  it("reads the layers at the size it draws, and hands the scratch pixels back", () => {
    const { canvas } = outputCanvas();
    const scratch = scratchCanvas();
    const half = { height: 2, width: 2 };
    const small = pixels(2, 2, () => BLACK);
    const drawImage = vi.fn();
    const context = {
      canvas: scratch,
      drawImage,
      getImageData: () => small,
    };
    Object.assign(scratch, { getContext: () => context });
    renderMockupOnCpu(sources(), canvas, half, () => scratch);
    for (const call of drawImage.mock.calls) {
      expect(call.slice(1)).toEqual([0, 0, 2, 2]);
    }
    expect(drawImage).toHaveBeenCalledTimes(3);
    expect([canvas.width, canvas.height]).toEqual([2, 2]);
    expect([scratch.width, scratch.height]).toEqual([0, 0]);
  });

  it("refuses device art that doesn't match the device, and a browser without a 2D canvas", () => {
    const { canvas } = outputCanvas();
    const wrong = layer(pixels(2, 2, () => BLACK));
    expect(() =>
      renderMockupOnCpu(
        sources({ mask: wrong }),
        canvas,
        DEVICE.size,
        scratchCanvas
      )
    ).toThrow(DEVICE_MESSAGE);
    const noContext = {
      getContext: () => null,
      height: 0,
      width: 0,
    } as unknown as HTMLCanvasElement;
    expect(() =>
      renderMockupOnCpu(sources(), canvas, DEVICE.size, () => noContext)
    ).toThrow(GPU_MESSAGE);
  });
});
