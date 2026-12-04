import type { Point, Size } from "@/lib/document/geometry";

// The workspace's pan is the page's offset from where it sits centred in
// the viewport. This is the pan that puts `pagePoint` (page px) under
// `screenPoint` (workspace px) at `zoom`: what zooming around a pointer,
// pinching, and dragging the canvas with a finger all come down to.
export const panToPin = (
  pagePoint: Point,
  screenPoint: Point,
  zoom: number,
  page: Size,
  viewport: Size
): Point => ({
  x:
    screenPoint.x -
    pagePoint.x * zoom -
    (viewport.width - page.width * zoom) / 2,
  y:
    screenPoint.y -
    pagePoint.y * zoom -
    (viewport.height - page.height * zoom) / 2,
});

// The page point under a workspace point, for a page drawn at `origin`
export const pagePointAt = (
  screenPoint: Point,
  origin: Point,
  zoom: number
): Point => ({
  x: (screenPoint.x - origin.x) / zoom,
  y: (screenPoint.y - origin.y) / zoom,
});

export const midpoint = (a: Point, b: Point): Point => ({
  x: (a.x + b.x) / 2,
  y: (a.y + b.y) / 2,
});

export const distance = (a: Point, b: Point): number =>
  Math.hypot(a.x - b.x, a.y - b.y);
