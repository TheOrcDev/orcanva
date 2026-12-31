import type { Size } from "@/lib/document/geometry";
import { drawEmptyDevice, renderMockup } from "@/lib/mockups/render";
import type { MockupSources } from "@/lib/mockups/render";
import { renderMockupOnCpu } from "@/lib/mockups/render-cpu";
import { fitInside } from "@/lib/mockups/source-size";
import { markMockupUndrawn } from "@/lib/mockups/undrawn";

// How a mockup was drawn: on the GPU, on the CPU, or not at all (the
// device with an empty screen)
type PaintResult = "gpu" | "cpu" | "failed";

interface Painters {
  // False: no WebGL2, or the GPU failed the draw (out of memory, a lost
  // context). Throws past the GPU's limit or on broken device art.
  gpu: (
    sources: MockupSources,
    target: HTMLCanvasElement,
    size: Size
  ) => boolean;
  // Throws when it can't
  cpu: (sources: MockupSources, target: HTMLCanvasElement, size: Size) => void;
  empty: (
    target: HTMLCanvasElement,
    sources: MockupSources,
    size: Size
  ) => void;
}

const PAINTERS: Painters = {
  cpu: renderMockupOnCpu,
  empty: (target, sources, size) =>
    drawEmptyDevice(target, sources.device, sources, size),
  gpu: renderMockup,
};

// The mockup into `target` at `size`: on the GPU, or else on the CPU (no
// WebGL2, art past the GPU's limit, or a failed GPU draw). When neither
// can, the device with an empty screen, and the canvas is marked undrawn
// (when it has a picture) so downloads fail rather than ship a blank screen.
export const paintMockup = (
  target: HTMLCanvasElement,
  sources: MockupSources,
  size: Size,
  painters: Painters = PAINTERS
): PaintResult => {
  let result: PaintResult = "failed";
  try {
    if (painters.gpu(sources, target, size)) {
      result = "gpu";
    }
  } catch {
    // The CPU has no texture limit; broken art fails there too
  }
  if (result === "failed") {
    try {
      painters.cpu(sources, target, size);
      result = "cpu";
    } catch {
      // Neither can: the device without its picture
    }
  }
  if (result === "failed") {
    painters.empty(target, sources, size);
  }
  // Without a picture, the empty screen is what it should show
  markMockupUndrawn(target, result === "failed" && sources.photo !== null);
  return result;
};

// The first preset tile paints the current screen after mount. The other
// tiles share its small composite until the art, picture or crop changes.
export const createMockupPreview = (
  sources: MockupSources,
  maxSide: number,
  create = () => document.createElement("canvas"),
  paint = paintMockup
) => {
  let canvas: HTMLCanvasElement | undefined;
  return () => {
    if (!canvas) {
      canvas = create();
      paint(canvas, sources, fitInside(sources.device.size, maxSide));
    }
    return canvas;
  };
};
