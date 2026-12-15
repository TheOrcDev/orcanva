// The mockup shader's composite on the CPU, for the server's PNG export and
// the mockup scripts. Node only: it reads files and decodes with sharp, and
// touches no DOM.
import sharp from "sharp";

import { coverCrop } from "@/lib/document/crop";
import type { Point } from "@/lib/document/geometry";
import type { ImageCrop } from "@/lib/document/schema";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import { applyHomography, screenHomography } from "@/lib/mockups/homography";
import { EMPTY_SCREEN } from "@/lib/mockups/shader";
import { MAX_IMAGE_SIDE } from "@/lib/upload/prepare-image";

// Straight (not premultiplied) RGBA, four bytes a pixel, rows top to bottom
export interface Rgba {
  data: Buffer;
  width: number;
  height: number;
}

// What the composite needs of a device
type MockupGeometry = Pick<DeviceMockup, "corners" | "screenAspect">;

// Where the device art lives on disk; DeviceMockup paths are under it

export const readRgba = async (file: string | Buffer): Promise<Rgba> => {
  const { data, info } = await sharp(file)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, height: info.height, width: info.width };
};

// Premultiplied RGBA (colour 0-255, alpha 0-1) at a fractional pixel,
// clamped to the edge, the way the shader's linear filter with
// CLAMP_TO_EDGE reads the photo.
const sampleBilinear = (image: Rgba, x: number, y: number): number[] => {
  const fx = Math.min(image.width - 1, Math.max(0, x - 0.5));
  const fy = Math.min(image.height - 1, Math.max(0, y - 0.5));
  const x0 = Math.floor(fx);
  const y0 = Math.floor(fy);
  const x1 = Math.min(image.width - 1, x0 + 1);
  const y1 = Math.min(image.height - 1, y0 + 1);
  const tx = fx - x0;
  const ty = fy - y0;
  const out = [0, 0, 0, 0];
  for (const [px, py, weight] of [
    [x0, y0, (1 - tx) * (1 - ty)],
    [x1, y0, tx * (1 - ty)],
    [x0, y1, (1 - tx) * ty],
    [x1, y1, tx * ty],
  ] as const) {
    const offset = (py * image.width + px) * 4;
    const alpha = image.data[offset + 3] / 255;
    out[0] += image.data[offset] * alpha * weight;
    out[1] += image.data[offset + 1] * alpha * weight;
    out[2] += image.data[offset + 2] * alpha * weight;
    out[3] += alpha * weight;
  }
  return out;
};

const EMPTY_SAMPLE = [EMPTY_SCREEN.r, EMPTY_SCREEN.g, EMPTY_SCREEN.b, 1];

// The screen's colour at screen UV (u, v): the photo through the crop, or
// the empty screen's grey
const screenSampler = (
  device: MockupGeometry,
  photo: Rgba | null,
  crop: ImageCrop | null
): ((u: number, v: number) => number[]) => {
  if (!photo) {
    return () => EMPTY_SAMPLE;
  }
  const shown =
    crop ?? coverCrop(photo, { height: 1, width: device.screenAspect });
  return (u, v) =>
    sampleBilinear(
      photo,
      (shown.x + u * shown.width) * photo.width,
      (shown.y + v * shown.height) * photo.height
    );
};

// The shader's composite: the photo through the inverse homography, at
// crop.xy + uv * crop.wh (a cover fit when the crop is null), times the
// mask, over the base, under the overlay. No photo shows EMPTY_SCREEN. All
// four images are straight RGBA; base, mask and overlay share one size.
export const composeMockup = (
  device: MockupGeometry,
  base: Rgba,
  mask: Rgba,
  overlay: Rgba,
  photo: Rgba | null,
  crop: ImageCrop | null
): Rgba => {
  const { inverse } = screenHomography(device.corners);
  const sample = screenSampler(device, photo, crop);
  const data = Buffer.alloc(base.data.length);
  for (let y = 0; y < base.height; y += 1) {
    for (let x = 0; x < base.width; x += 1) {
      const offset = (y * base.width + x) * 4;
      const uv = applyHomography(inverse, x + 0.5, y + 0.5);
      const inside = uv.x >= 0 && uv.x <= 1 && uv.y >= 0 && uv.y <= 1;
      const maskAlpha = mask.data[offset + 3] / 255;
      const screen =
        inside && maskAlpha > 0 ? sample(uv.x, uv.y) : [0, 0, 0, 0];
      const screenRgb = screen.slice(0, 3).map((value) => value * maskAlpha);
      const screenAlpha = screen[3] * maskAlpha;
      const baseAlpha = base.data[offset + 3] / 255;
      const topAlpha = overlay.data[offset + 3] / 255;
      const underAlpha = screenAlpha + baseAlpha * (1 - screenAlpha);
      const finalAlpha = topAlpha + underAlpha * (1 - topAlpha);
      for (let channel = 0; channel < 3; channel += 1) {
        const under =
          screenRgb[channel] +
          base.data[offset + channel] * baseAlpha * (1 - screenAlpha);
        const premultiplied =
          overlay.data[offset + channel] * topAlpha + under * (1 - topAlpha);
        data[offset + channel] =
          finalAlpha > 0 ? Math.round(premultiplied / finalAlpha) : 0;
      }
      data[offset + 3] = Math.round(finalAlpha * 255);
    }
  }
  return { data, height: base.height, width: base.width };
};

// Upright, and no larger than the editor would upload it to the GPU
const readPhoto = async (photo: Buffer): Promise<Rgba> => {
  const { data, info } = await sharp(photo)
    .autoOrient()
    .resize({
      fit: "inside",
      height: MAX_IMAGE_SIDE,
      width: MAX_IMAGE_SIDE,
      withoutEnlargement: true,
    })
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, height: info.height, width: info.width };
};

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

// The photo shrunk so the part the crop shows is about the screen's pixel
// size. Sampling a much larger photo with four taps aliases fine detail
// (text, stripes) into moiré, where the editor's mip chain averages it. The
// crop is in fractions of the photo, so it holds at the new size.
export const fitPhotoToScreen = async (
  device: MockupGeometry,
  photo: Rgba,
  crop: ImageCrop | null
): Promise<Rgba> => {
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
    return photo;
  }
  const width = Math.max(1, Math.round(photo.width * scale));
  const height = Math.max(1, Math.round(photo.height * scale));
  const { data, info } = await sharp(photo.data, {
    raw: { channels: 4, height: photo.height, width: photo.width },
  })
    .resize({ fit: "fill", height, kernel: "lanczos3", width })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, height: info.height, width: info.width };
};

interface MockupPngOptions {
  device: DeviceMockup;
  // Encoded picture bytes (any format sharp reads), or null for an empty
  // screen
  photo: Buffer | null;
  crop: ImageCrop | null;
  // Reads a device file by its path on the site (/mockup-files/…). The
  // caller reads it: a path built here at run time makes Next's file
  // tracing copy the whole project into the server bundle.
  readDeviceFile: (file: string) => Promise<Uint8Array>;
}

// The mockup as a PNG at the device art's pixel size, the same picture the
// editor draws
export const renderMockupPng = async ({
  crop,
  device,
  photo,
  readDeviceFile,
}: MockupPngOptions): Promise<Buffer> => {
  const layer = async (file: string) =>
    readRgba(Buffer.from(await readDeviceFile(file)));
  const [base, mask, overlay, picture] = await Promise.all([
    layer(device.base),
    layer(device.mask),
    layer(device.overlay),
    photo ? readPhoto(photo) : null,
  ]);
  const fitted = picture ? await fitPhotoToScreen(device, picture, crop) : null;
  const image = composeMockup(device, base, mask, overlay, fitted, crop);
  return sharp(image.data, {
    raw: { channels: 4, height: image.height, width: image.width },
  })
    .png()
    .toBuffer();
};
