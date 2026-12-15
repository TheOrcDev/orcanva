// The /mockups page's way to draw when the browser has no WebGL2: the same
// CPU composite the editor falls back to (lib/mockups/paint.ts), so the
// preview and the PNG download still show the picture on the screen.
import type { ImageCrop } from "@/lib/document/schema";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import type { DeviceImages } from "@/lib/mockups/render";
import { renderMockupOnCpu } from "@/lib/mockups/render-cpu";
import { MockupWarp } from "@/lib/mockups/warp";

// How the page draws: the GPU warp, or null for the CPU
export const createViewportWarp = (
  canvas: HTMLCanvasElement,
  create: (canvas: HTMLCanvasElement) => MockupWarp = MockupWarp.create
): MockupWarp | null => {
  try {
    return create(canvas);
  } catch {
    // No WebGL2: the canvas has no context yet, so the CPU can take it
    return null;
  }
};

// What the CPU path keeps between draws, so panning and zooming only
// composite again
export interface CpuMockup extends DeviceImages {
  device: DeviceMockup;
  photo: ImageBitmap;
}

// Draws `mockup` into `canvas` at the device's own size; false when it
// can't (no 2D canvas, broken device art)
export const paintViewportOnCpu = (
  canvas: HTMLCanvasElement,
  mockup: CpuMockup,
  crop: ImageCrop,
  render: typeof renderMockupOnCpu = renderMockupOnCpu
): boolean => {
  try {
    render({ ...mockup, crop }, canvas, mockup.device.size);
    return true;
  } catch {
    return false;
  }
};

export const closeCpuMockup = (mockup: CpuMockup | null) => {
  if (!mockup) {
    return;
  }
  for (const image of [mockup.base, mockup.mask, mockup.overlay]) {
    image.close();
  }
  mockup.photo.close();
};

// The canvas as a PNG, as the GPU path's download makes it
export const canvasPng = (canvas: HTMLCanvasElement): Promise<Blob | null> => {
  const { promise, resolve } = Promise.withResolvers<Blob | null>();
  canvas.toBlob(resolve, "image/png");
  return promise;
};
