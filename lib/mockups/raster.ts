// The mockup shader's composite on the CPU, for the server's PNG export and
// the mockup scripts: compose.ts's composite, with sharp to decode, resize
// and encode. Node only: it reads files and decodes with sharp, and touches
// no DOM.
import sharp from "sharp";

import type { Size } from "@/lib/document/geometry";
import type { ImageCrop } from "@/lib/document/schema";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import {
  composeMockupInto,
  fittedPhotoSize,
  geometryAt,
  sameSize,
} from "@/lib/mockups/compose";
import type { DeviceArt, MockupGeometry } from "@/lib/mockups/compose";
import { MAX_IMAGE_SIDE } from "@/lib/upload/prepare-image";

export { mockupRasterSize } from "@/lib/mockups/compose";

// Straight (not premultiplied) RGBA, four bytes a pixel, rows top to bottom
export interface Rgba {
  data: Buffer;
  width: number;
  height: number;
}

export const readRgba = async (file: string | Buffer): Promise<Rgba> => {
  const { data, info } = await sharp(file)
    .ensureAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, height: info.height, width: info.width };
};

// The shader's composite (composeMockupInto): the photo through the
// inverse homography, at crop.xy + uv * crop.wh (a cover fit when the crop
// is null), times the mask, over the base, under the overlay. No photo shows
// EMPTY_SCREEN. All four images are straight RGBA; base, mask and overlay
// share one size.
export const composeMockup = (
  device: MockupGeometry,
  base: Rgba,
  mask: Rgba,
  overlay: Rgba,
  photo: Rgba | null,
  crop: ImageCrop | null
): Rgba => {
  const data = Buffer.alloc(base.data.length);
  composeMockupInto(device, { base, mask, overlay }, photo, crop, data);
  return { data, height: base.height, width: base.width };
};

// A picture sharp couldn't decode (renderMockupPng), told apart from the
// device's layers failing so an export can say which part is broken
export class UnreadablePictureError extends Error {
  constructor(cause: unknown) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    super(`The picture couldn't be decoded (${reason})`, { cause });
    this.name = "UnreadablePictureError";
  }
}

// Upright, and no larger than the editor would upload it to the GPU
const decodePhoto = async (photo: Buffer): Promise<Rgba> => {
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

const readPhoto = async (photo: Buffer): Promise<Rgba> => {
  try {
    return await decodePhoto(photo);
  } catch (error) {
    throw new UnreadablePictureError(error);
  }
};

// The photo shrunk so the part the crop shows is about the screen's pixel
// size (fittedPhotoSize)
export const fitPhotoToScreen = async (
  device: MockupGeometry,
  photo: Rgba,
  crop: ImageCrop | null
): Promise<Rgba> => {
  const fitted = fittedPhotoSize(device, photo, crop);
  if (!fitted) {
    return photo;
  }
  const { height, width } = fitted;
  const { data, info } = await sharp(photo.data, {
    raw: { channels: 4, height: photo.height, width: photo.width },
  })
    .resize({ fit: "fill", height, kernel: "lanczos3", width })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, height: info.height, width: info.width };
};

// A device's base, mask and overlay, decoded, all one size: the art's own
// or smaller (readDeviceLayers, resizeLayers)
export interface DeviceLayers {
  base: Rgba;
  mask: Rgba;
  overlay: Rgba;
}

type DeviceFiles = Pick<DeviceMockup, "base" | "mask" | "overlay" | "size">;

// Reads a device file by its path on the site (/mockup-files/…). The caller
// reads it: a path built here at run time makes Next's file tracing copy the
// whole project into the server bundle.
type ReadDeviceFile = (file: string) => Promise<Uint8Array>;

// One layer file decoded at `size`. Below the art's size it shrinks as it
// decodes, so the full-size raster never reaches the JS heap; sharp
// premultiplies alpha while it resamples, so a clear pixel's colour doesn't
// bleed into its neighbours.
const readLayer = async (
  bytes: Uint8Array,
  art: Size,
  size: Size
): Promise<Rgba> => {
  if (sameSize(art, size)) {
    return readRgba(Buffer.from(bytes));
  }
  const { data, info } = await sharp(Buffer.from(bytes))
    .ensureAlpha()
    .resize({ fit: "fill", height: size.height, width: size.width })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, height: info.height, width: info.width };
};

// A device's three layers, read through `readDeviceFile` and decoded at
// `size`: the art's own size by default, or smaller (mockupRasterSize)
export const readDeviceLayers = async (
  device: DeviceFiles,
  readDeviceFile: ReadDeviceFile,
  size: Size = device.size
): Promise<DeviceLayers> => {
  const [base, mask, overlay] = await Promise.all(
    [device.base, device.mask, device.overlay].map(async (file) =>
      readLayer(await readDeviceFile(file), device.size, size)
    )
  );
  return { base, mask, overlay };
};

const resizeRgba = async (image: Rgba, size: Size): Promise<Rgba> => {
  const { data, info } = await sharp(image.data, {
    raw: { channels: 4, height: image.height, width: image.width },
  })
    .resize({ fit: "fill", height: size.height, width: size.width })
    .raw()
    .toBuffer({ resolveWithObject: true });
  return { data, height: info.height, width: info.width };
};

// Layers shrunk to `size`, for a composite drawn smaller than the layers
// were decoded at. The same layers when they're that size already.
export const resizeLayers = async (
  layers: DeviceLayers,
  size: Size
): Promise<DeviceLayers> => {
  if (sameSize(layers.base, size)) {
    return layers;
  }
  const [base, mask, overlay] = await Promise.all(
    [layers.base, layers.mask, layers.overlay].map((layer) =>
      resizeRgba(layer, size)
    )
  );
  return { base, mask, overlay };
};

interface MockupPngOptions {
  device: DeviceArt;
  // The device's layers (readDeviceLayers), at the art's size or smaller;
  // the PNG takes their size
  layers: DeviceLayers;
  // Encoded picture bytes (any format sharp reads), or null for an empty
  // screen. One sharp can't read throws UnreadablePictureError.
  photo: Buffer | null;
  crop: ImageCrop | null;
}

// The mockup as a PNG at its layers' size, the same picture the editor draws
export const renderMockupPng = async ({
  crop,
  device,
  layers,
  photo,
}: MockupPngOptions): Promise<Buffer> => {
  const { base, mask, overlay } = layers;
  const geometry = geometryAt(device, base);
  const picture = photo ? await readPhoto(photo) : null;
  const fitted = picture
    ? await fitPhotoToScreen(geometry, picture, crop)
    : null;
  const image = composeMockup(geometry, base, mask, overlay, fitted, crop);
  return sharp(image.data, {
    raw: { channels: 4, height: image.height, width: image.width },
  })
    .png()
    .toBuffer();
};
