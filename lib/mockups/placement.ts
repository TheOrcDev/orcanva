import {
  clampCropShape,
  coverCrop,
  MIN_CROP_FRACTION,
} from "@/lib/document/crop";
import type { Size } from "@/lib/document/geometry";
import type { ImageCrop } from "@/lib/document/schema";

// One wheel notch. Below 1 zooms in.
export const WHEEL_ZOOM_IN = 0.9;

// The part of a photo that covers a screen of this aspect (width / height).
export const initialCrop = (photo: Size, screenAspect: number): ImageCrop =>
  coverCrop(photo, { height: 1, width: screenAspect });

// Between 0 and `max`, or 0 when nothing fits
const within = (value: number, max: number): number =>
  Math.max(0, Math.min(max, value));

// `deltaU` and `deltaV` are how far the pointer moved in screen UV. Subtracting
// them makes the photo follow the pointer. A pan only moves the crop, held
// inside the photo: its size stays, even under the minimum (cover fit on a
// panorama), so the photo keeps its proportions.
export const panCrop = (
  crop: ImageCrop,
  deltaU: number,
  deltaV: number
): ImageCrop => ({
  ...crop,
  x: within(crop.x - deltaU * crop.width, 1 - crop.width),
  y: within(crop.y - deltaV * crop.height, 1 - crop.height),
});

// Scales the crop around a screen point. A factor below 1 zooms in. The
// crop scales evenly, so the photo keeps its proportions: zooming in stops
// once its shorter side reaches the minimum (or at once, for a crop already
// under it), and zooming out once its longer side spans the photo. Clamping
// can nudge the point when the window hits the edge of the photo.
export const zoomCropAt = (
  crop: ImageCrop,
  u: number,
  v: number,
  factor: number
): ImageCrop => {
  const minFactor = Math.min(
    1,
    MIN_CROP_FRACTION / Math.min(crop.width, crop.height)
  );
  const maxFactor = Math.max(1, 1 / Math.max(crop.width, crop.height));
  const scale = Math.min(maxFactor, Math.max(minFactor, factor));
  const width = crop.width * scale;
  const height = crop.height * scale;
  return clampCropShape({
    height,
    width,
    x: crop.x + u * (crop.width - width),
    y: crop.y + v * (crop.height - height),
  });
};

// The deltaY of one mouse wheel notch, in pixels.
export const WHEEL_NOTCH = 100;

// A notch zooms by WHEEL_ZOOM_IN. A trackpad sends many small deltas, so each
// zooms by its share of a notch, and a big jump is held to one notch.
export const wheelFactor = (deltaY: number): number => {
  const notches = Math.min(1, Math.max(-1, deltaY / WHEEL_NOTCH));
  return WHEEL_ZOOM_IN ** -notches;
};

// The hit test. The shader still uses the mask's real alpha.
export const isOnScreen = (u: number, v: number, maskAlpha: number): boolean =>
  u >= 0 && u <= 1 && v >= 0 && v <= 1 && maskAlpha > 0.5;
