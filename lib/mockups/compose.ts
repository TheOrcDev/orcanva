// The mockup shader's composite on the CPU, on raw RGBA: no sharp, no DOM.
// The server's PNG export and the scripts use it through raster.ts (with
// sharp to decode and encode), and the editor uses it when the browser has
// no WebGL2 (render-cpu.ts, with a 2D canvas to decode and show it).
import { coverCrop } from "@/lib/document/crop";
import type { Point, Size } from "@/lib/document/geometry";
import type { ImageCrop } from "@/lib/document/schema";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import { applyHomography, screenHomography } from "@/lib/mockups/homography";
import { EMPTY_SCREEN } from "@/lib/mockups/shader";

// A Node Buffer, or a canvas's ImageData bytes
export type PixelBytes = Uint8Array | Uint8ClampedArray;

// Straight (not premultiplied) RGBA, four bytes a pixel, rows top to bottom
export interface Pixels {
  data: PixelBytes;
  width: number;
  height: number;
}

// What the composite needs of a device
export type MockupGeometry = Pick<DeviceMockup, "corners" | "screenAspect">;

// What drawing a device at a size needs of it
export type DeviceArt = MockupGeometry & Pick<DeviceMockup, "size">;

// Premultiplied RGBA (colour 0-255, alpha 0-1) at a fractional pixel,
// clamped to the edge, the way the shader's linear filter with
// CLAMP_TO_EDGE reads the photo. Written into `out`, so a composite of
// millions of pixels allocates nothing per pixel.
const sampleBilinear = (
  image: Pixels,
  x: number,
  y: number,
  out: Float64Array
) => {
  const fx = Math.min(image.width - 1, Math.max(0, x - 0.5));
  const fy = Math.min(image.height - 1, Math.max(0, y - 0.5));
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(image.width - 1, x0 + 1);
  const y1 = Math.min(image.height - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;
  out.fill(0);
  const tap = (px: number, py: number, weight: number) => {
    const offset = (py * image.width + px) * 4;
    const alpha = image.data[offset + 3] / 255;
    out[0] += image.data[offset] * alpha * weight;
    out[1] += image.data[offset + 1] * alpha * weight;
    out[2] += image.data[offset + 2] * alpha * weight;
    out[3] += alpha * weight;
  };
  tap(x0, y0, (1 - tx) * (1 - ty));
  tap(x1, y0, tx * (1 - ty));
  tap(x0, y1, (1 - tx) * ty);
  tap(x1, y1, tx * ty);
};

const EMPTY_SAMPLE = [EMPTY_SCREEN.r, EMPTY_SCREEN.g, EMPTY_SCREEN.b, 1];

// Writes the screen's colour at screen UV (u, v) into `out`: the photo
// through the crop, or the empty screen's grey
const screenSampler = (
  device: MockupGeometry,
  photo: Pixels | null,
  crop: ImageCrop | null
): ((u: number, v: number, out: Float64Array) => void) => {
  if (!photo) {
    return (_u, _v, out) => out.set(EMPTY_SAMPLE);
  }
  const shown =
    crop ?? coverCrop(photo, { height: 1, width: device.screenAspect });
  return (u, v, out) =>
    sampleBilinear(
      photo,
      (shown.x + u * shown.width) * photo.width,
      (shown.y + v * shown.height) * photo.height,
      out
    );
};

// The shader's composite, written into `out` (base's size): the photo
// through the inverse homography, at crop.xy + uv * crop.wh (a cover fit
// when the crop is null), times the mask, over the base, under the overlay.
// No photo shows EMPTY_SCREEN. All four images are straight RGBA; base,
// mask and overlay share one size.
export const composeMockupInto = (
  device: MockupGeometry,
  { base, mask, overlay }: { base: Pixels; mask: Pixels; overlay: Pixels },
  photo: Pixels | null,
  crop: ImageCrop | null,
  out: PixelBytes
): void => {
  if (out.length !== base.data.length) {
    throw new RangeError("The composite's pixels aren't the device's size");
  }
  const { inverse } = screenHomography(device.corners);
  const sample = screenSampler(device, photo, crop);
  const screen = new Float64Array(4);
  for (let y = 0; y < base.height; y += 1) {
    for (let x = 0; x < base.width; x += 1) {
      const offset = (y * base.width + x) * 4;
      const uv = applyHomography(inverse, x + 0.5, y + 0.5);
      const inside = uv.x >= 0 && uv.x <= 1 && uv.y >= 0 && uv.y <= 1;
      const maskAlpha = mask.data[offset + 3] / 255;
      if (inside && maskAlpha > 0) {
        sample(uv.x, uv.y, screen);
      } else {
        screen.fill(0);
      }
      const screenAlpha = screen[3] * maskAlpha;
      const baseAlpha = base.data[offset + 3] / 255;
      const topAlpha = overlay.data[offset + 3] / 255;
      const underAlpha = screenAlpha + baseAlpha * (1 - screenAlpha);
      const finalAlpha = topAlpha + underAlpha * (1 - topAlpha);
      for (let channel = 0; channel < 3; channel += 1) {
        const under =
          screen[channel] * maskAlpha +
          base.data[offset + channel] * baseAlpha * (1 - screenAlpha);
        const premultiplied =
          overlay.data[offset + channel] * topAlpha + under * (1 - topAlpha);
        out[offset + channel] =
          finalAlpha > 0 ? Math.round(premultiplied / finalAlpha) : 0;
      }
      out[offset + 3] = Math.round(finalAlpha * 255);
    }
  }
};

export const sameSize = (a: Size, b: Size): boolean =>
  a.width === b.width && a.height === b.height;

// The size to composite a device at when it's drawn `drawn` big: the art's
// proportions, big enough to cover the drawn box on both axes, and never
// larger than the art. Memory and time then follow what's drawn, not the
// art's 1,200-2,000 px.
export const mockupRasterSize = (art: Size, drawn: Size): Size => {
  const scale = Math.min(
    1,
    Math.max(drawn.width / art.width, drawn.height / art.height)
  );
  return {
    height: Math.max(1, Math.ceil(art.height * scale)),
    width: Math.max(1, Math.ceil(art.width * scale)),
  };
};

// The device's screen corners on layers of `size`; the corners are in the
// art's pixels
export const geometryAt = (device: DeviceArt, size: Size): MockupGeometry => {
  if (sameSize(device.size, size)) {
    return device;
  }
  const scaleX = size.width / device.size.width;
  const scaleY = size.height / device.size.height;
  const [tl, tr, br, bl] = device.corners.map((corner) => ({
    x: corner.x * scaleX,
    y: corner.y * scaleY,
  }));
  return { corners: [tl, tr, br, bl], screenAspect: device.screenAspect };
};

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

// The size to shrink a photo to so the part the crop shows is about the
// screen's pixel size, or null when it's that small already. Sampling a
// much larger photo with four taps aliases fine detail (text, stripes) into
// moiré, where the GPU's mip chain averages it. The crop is in fractions of
// the photo, so it holds at the new size.
export const fittedPhotoSize = (
  device: MockupGeometry,
  photo: Size,
  crop: ImageCrop | null
): Size | null => {
  const [tl, tr, br, bl] = device.corners;
  const screenWidth = Math.max(distance(tl, tr), distance(bl, br));
  const screenHeight = Math.max(distance(tl, bl), distance(tr, br));
  const shown =
    crop ?? coverCrop(photo, { height: 1, width: device.screenAspect });
  const scale = Math.max(
    screenWidth / (shown.width * photo.width),
    screenHeight / (shown.height * photo.height)
  );
  if (!(scale < 1)) {
    return null;
  }
  return {
    height: Math.max(1, Math.round(photo.height * scale)),
    width: Math.max(1, Math.round(photo.width * scale)),
  };
};
