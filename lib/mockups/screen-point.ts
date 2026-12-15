import type { Point, Size } from "@/lib/document/geometry";
import type { ImageCrop } from "@/lib/document/schema";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import { applyHomography } from "@/lib/mockups/homography";
import type { Matrix3 } from "@/lib/mockups/homography";
import { initialCrop } from "@/lib/mockups/placement";

// Where the editor's pointer lands on a mockup's screen. A mockup's box is
// its device art scaled evenly, so a point in the box (the element's own
// space, its rotation and the zoom undone) scales to a device pixel, and
// the device's inverse homography takes that to the screen's UV.

type DeviceShape = Pick<DeviceMockup, "corners" | "size">;

// Pixels per wheel unit, by WheelEvent.deltaMode: pixels, lines, pages
const WHEEL_PIXELS = [1, 40, 800] as const;

// A point in the box, in device art pixels
export const devicePixel = (
  device: Pick<DeviceMockup, "size">,
  box: Size,
  local: Point
): Point => ({
  x: (local.x * device.size.width) / box.width,
  y: (local.y * device.size.height) / box.height,
});

// A point in the box, on the screen: 0..1 on both axes when it's on it
export const screenUv = (
  device: Pick<DeviceMockup, "size">,
  inverse: Matrix3,
  box: Size,
  local: Point
): Point => {
  const pixel = devicePixel(device, box, local);
  return applyHomography(inverse, pixel.x, pixel.y);
};

export const isOnScreenUv = ({ x, y }: Point): boolean =>
  x >= 0 && x <= 1 && y >= 0 && y <= 1;

// The screen's corners in the box (top-left, top-right, bottom-right,
// bottom-left), for its outline and hit area
export const screenQuad = (device: DeviceShape, box: Size): Point[] =>
  device.corners.map((corner) => ({
    x: (corner.x * box.width) / device.size.width,
    y: (corner.y * box.height) / device.size.height,
  }));

// The middle of the screen in the box. An angled screen's middle isn't the
// average of its corners, so it goes through the homography.
export const screenCentre = (
  device: Pick<DeviceMockup, "size">,
  forward: Matrix3,
  box: Size
): Point => {
  const pixel = applyHomography(forward, 0.5, 0.5);
  return {
    x: (pixel.x * box.width) / device.size.width,
    y: (pixel.y * box.height) / device.size.height,
  };
};

// A wheel event's vertical scroll in pixels, whatever unit it came in
export const wheelPixels = (deltaY: number, deltaMode: number): number =>
  deltaY * (WHEEL_PIXELS[deltaMode] ?? 1);

// The part of the picture a mockup shows: its own crop, or (null) a cover
// fit of the picture on the device's screen
export const shownCrop = (
  crop: ImageCrop | null,
  photo: Size,
  screenAspect: number
): ImageCrop => crop ?? initialCrop(photo, screenAspect);
