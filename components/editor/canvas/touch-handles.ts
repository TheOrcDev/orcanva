import type Konva from "konva";

// Handles on the canvas are sized for a mouse; under a finger (a coarse
// pointer) they're drawn bigger and take presses well around them, so
// they're about 40px to hit. Screen pixels.
export const TOUCH_ANCHOR_SIZE = 18;
export const TOUCH_ROTATE_OFFSET = 36;
const TOUCH_ANCHOR_HIT = 22;
// A side needs room for its two corners and a middle handle between them
const ROOM_FOR_MIDDLE = TOUCH_ANCHOR_SIZE * 3;

const isSideMiddle = (anchor: Konva.Node) =>
  anchor.hasName("middle-left") || anchor.hasName("middle-right");
const isEdgeMiddle = (anchor: Konva.Node) =>
  anchor.hasName("top-center") || anchor.hasName("bottom-center");

// A Transformer's anchorStyleFunc: widen each handle's hit area past its
// drawn edge, and drop a middle handle where the box is too short (or
// narrow) for it, so it doesn't sit on top of the corners (and the words of
// a one-line text). Konva has placed and shown the handles when it runs.
export const widenAnchorHit = (anchor: Konva.Rect) => {
  anchor.hitStrokeWidth(TOUCH_ANCHOR_HIT);
  const transformer = anchor.getParent();
  const topLeft = transformer?.findOne(".top-left");
  const bottomRight = transformer?.findOne(".bottom-right");
  if (!(topLeft && bottomRight)) {
    return;
  }
  const width = Math.abs(bottomRight.x() - topLeft.x());
  const height = Math.abs(bottomRight.y() - topLeft.y());
  if (
    (isSideMiddle(anchor) && height < ROOM_FOR_MIDDLE) ||
    (isEdgeMiddle(anchor) && width < ROOM_FOR_MIDDLE)
  ) {
    anchor.visible(false);
  }
};
