import type { Point, Rect, Size } from "@/lib/document/geometry";
import type { ImageCrop } from "@/lib/document/schema";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import { deviceBox } from "@/lib/mockups/device-box";
import { applyHomography, screenHomography } from "@/lib/mockups/homography";
import type { Matrix3 } from "@/lib/mockups/homography";
import { initialCrop } from "@/lib/mockups/placement";

// Where the editor's pointer lands on a mockup's screen. A mockup's box is
// its device art scaled evenly, so a point in the box (the element's own
// space, its rotation and the zoom undone) scales to a device pixel, and
// the device's inverse homography takes that to the screen's UV.

type DeviceShape = Pick<DeviceMockup, "corners" | "size" | "bounds">;

// Pixels per wheel unit, by WheelEvent.deltaMode: pixels, lines, pages
const WHEEL_PIXELS = [1, 40, 800] as const;

// A point in the box, in device art pixels
export const devicePixel = (
  device: Pick<DeviceMockup, "size" | "bounds">,
  box: Size,
  local: Point
): Point => {
  const art = deviceBox(device);
  return {
    x: art.x + (local.x * art.width) / box.width,
    y: art.y + (local.y * art.height) / box.height,
  };
};

const boxPoint = (art: Rect, box: Size, pixel: Point): Point => ({
  x: ((pixel.x - art.x) * box.width) / art.width,
  y: ((pixel.y - art.y) * box.height) / art.height,
});

// A point in the box, on the screen: 0..1 on both axes when it's on it
export const screenUv = (
  device: Pick<DeviceMockup, "size" | "bounds">,
  inverse: Matrix3,
  box: Size,
  local: Point
): Point => {
  const pixel = devicePixel(device, box, local);
  return applyHomography(inverse, pixel.x, pixel.y);
};

export const isOnScreenUv = ({ x, y }: Point): boolean =>
  x >= 0 && x <= 1 && y >= 0 && y <= 1;

// A projected corner on a rounded screen can extend past the visible
// device. Intersect the outline with the box without moving the UV map.
const clipEdge = (
  points: Point[],
  axis: "x" | "y",
  edge: number,
  lower: boolean
): Point[] => {
  let previous = points.at(-1);
  if (!previous) {
    return [];
  }
  const result: Point[] = [];
  const inside = (p: Point) => (lower ? p[axis] >= edge : p[axis] <= edge);
  for (const point of points) {
    if (inside(point) !== inside(previous)) {
      const t = (edge - previous[axis]) / (point[axis] - previous[axis]);
      const other = axis === "x" ? "y" : "x";
      const value = previous[other] + t * (point[other] - previous[other]);
      result.push(axis === "x" ? { x: edge, y: value } : { x: value, y: edge });
    }
    if (inside(point)) {
      result.push(point);
    }
    previous = point;
  }
  return result;
};

// The visible screen polygon for the outline and hit area.
export const screenQuad = (device: DeviceShape, box: Size): Point[] => {
  const art = deviceBox(device);
  const points = device.corners.map((corner) => boxPoint(art, box, corner));
  const horizontal = clipEdge(
    clipEdge(points, "x", 0, true),
    "x",
    box.width,
    false
  );
  return clipEdge(clipEdge(horizontal, "y", 0, true), "y", box.height, false);
};

// The middle of the screen in the box. An angled screen's middle isn't the
// average of its corners, so it goes through the homography.
export const screenCentre = (
  device: Pick<DeviceMockup, "size" | "bounds">,
  forward: Matrix3,
  box: Size
): Point => {
  const pixel = applyHomography(forward, 0.5, 0.5);
  return boxPoint(deviceBox(device), box, pixel);
};

// The two-line hint is horizontal. Use the projected edge lengths instead
// of the bounding box, which includes the tilt of the entire phone.
export const screenHintLayout = (device: DeviceShape, box: Size) => {
  const { forward } = screenHomography(device.corners);
  const centre = screenCentre(device, forward, box);
  const art = deviceBox(device);
  const [tl, tr, br, bl] = device.corners;
  const across = (Math.min(tr.x - tl.x, br.x - bl.x) * box.width) / art.width;
  const down = (Math.min(bl.y - tl.y, br.y - tr.y) * box.height) / art.height;
  const fontSize = Math.min(across, down) * 0.075;
  const width = 11 * fontSize;
  const lineHeight = 1.2;
  const height = 2 * lineHeight * fontSize;
  return {
    fontSize,
    height,
    lineHeight,
    width,
    x: centre.x - width / 2,
    y: centre.y - height / 2,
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
