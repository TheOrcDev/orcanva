import type Konva from "konva";

// Handles on the canvas are sized for a mouse; under a finger (a coarse
// pointer) they're drawn bigger and take presses well around them, so
// they're about 40px to hit. Screen pixels.
export const TOUCH_ANCHOR_SIZE = 18;
export const TOUCH_ROTATE_OFFSET = 36;
const TOUCH_ANCHOR_HIT = 22;

// A Transformer's anchorStyleFunc: widen each handle's hit area past its
// drawn edge
export const widenAnchorHit = (anchor: Konva.Rect) => {
  anchor.hitStrokeWidth(TOUCH_ANCHOR_HIT);
};
