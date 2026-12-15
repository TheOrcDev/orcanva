import type { DesignElement } from "@/lib/document/schema";

// Whether an element's picture (an image's or a frame's photo, a mockup's
// composite) adds pixels to the page. A hidden element, or one at 0%
// opacity, draws nothing, so its picture isn't mounted: it neither loads
// its photo nor queues effects, and no export waits for it. The rule
// drawnPictureIds (lib/export/drawn-pictures.ts) applies to what an
// export prepares.
export const drawsPicture = (
  element: Pick<DesignElement, "opacity" | "visible">
): boolean => element.visible && element.opacity > 0;

// What an element with a picture mounts on the canvas: the picture, or an
// empty stand-in of its size that loads nothing. At 0% opacity the stand-in
// can still be clicked, dragged, resized and cropped; hidden, its group
// isn't drawn, but it keeps the element's size, so a hidden element
// selected from the Layers panel gets handles around its box, not a point.
type PictureMount = "picture" | "stand-in";

export const pictureMount = (
  element: Pick<DesignElement, "opacity" | "visible">
): PictureMount => (drawsPicture(element) ? "picture" : "stand-in");
