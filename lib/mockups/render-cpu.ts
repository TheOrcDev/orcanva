// The mockup drawn on the CPU, for a browser without WebGL2 (or whose GPU
// can't take a device's art): the device layers and the picture are drawn
// into a 2D canvas at the size they're needed and read back as RGBA, then
// compose.ts composites them as the server does and the result is put in
// the target. Slower than the GPU, but the screen shows its picture.
import type { Size } from "@/lib/document/geometry";
import {
  composeMockupInto,
  fittedPhotoSize,
  geometryAt,
  sameSize,
} from "@/lib/mockups/compose";
import type { Pixels } from "@/lib/mockups/compose";
import { DEVICE_MESSAGE, GPU_MESSAGE } from "@/lib/mockups/messages";
import type { MockupSources } from "@/lib/mockups/render";
import { fitInside, sourceSize } from "@/lib/mockups/source-size";
import { MAX_IMAGE_SIDE } from "@/lib/upload/prepare-image";

// A scratch canvas to read pixels through (a new <canvas> in the browser)
type CreateCanvas = () => HTMLCanvasElement;

const createCanvas: CreateCanvas = () => document.createElement("canvas");

// `image` drawn at `size` on the scratch canvas, read back as straight RGBA
const readPixels = (
  context: CanvasRenderingContext2D,
  image: CanvasImageSource,
  size: Size
): Pixels => {
  // Resizing a canvas clears it
  context.canvas.width = size.width;
  context.canvas.height = size.height;
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = "high";
  context.drawImage(image, 0, 0, size.width, size.height);
  return context.getImageData(0, 0, size.width, size.height);
};

// Draws the mockup into `target` at `size` (the art's size or smaller, in
// its proportions). Throws DEVICE_MESSAGE when the device's images don't
// match its size, GPU_MESSAGE when there's no 2D canvas to draw with, and
// the browser's error when a canvas can't be read back.
export const renderMockupOnCpu = (
  sources: MockupSources,
  target: HTMLCanvasElement,
  size: Size,
  newCanvas: CreateCanvas = createCanvas
): void => {
  const { base, crop, device, mask, overlay, photo } = sources;
  if (![base, mask, overlay].every((layer) => sameSize(layer, device.size))) {
    throw new Error(DEVICE_MESSAGE);
  }
  const output = target.getContext("2d");
  const scratch = newCanvas();
  try {
    const context = scratch.getContext("2d", { willReadFrequently: true });
    if (!(output && context)) {
      throw new Error(GPU_MESSAGE);
    }
    const layers = {
      base: readPixels(context, base, size),
      mask: readPixels(context, mask, size),
      overlay: readPixels(context, overlay, size),
    };
    const geometry = geometryAt(device, size);
    let picture: Pixels | null = null;
    if (photo) {
      // No larger than the GPU path uploads it, then about the screen's size
      const own = fitInside(sourceSize(photo), MAX_IMAGE_SIDE);
      picture = readPixels(
        context,
        photo,
        fittedPhotoSize(geometry, own, crop) ?? own
      );
    }
    const composite = output.createImageData(size.width, size.height);
    composeMockupInto(geometry, layers, picture, crop, composite.data);
    if (target.width !== size.width || target.height !== size.height) {
      target.width = size.width;
      target.height = size.height;
    }
    output.putImageData(composite, 0, 0);
  } finally {
    // Hand the scratch pixels back now rather than at GC
    scratch.width = 0;
    scratch.height = 0;
  }
};
