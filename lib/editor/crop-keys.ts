// Where a key press lands while a picture is being adjusted: in a popup
// (which owns its keys, Escape closing it), in a field (a text field, a
// slider or another widget that moves with the arrow keys and acts on Enter
// itself), on another control that acts on Enter itself (a button on the
// crop's own toolbar), or anywhere else (the canvas, the page)
export type CropKeyTarget = "popup" | "field" | "control" | "elsewhere";

// How far the picture moves on the screen, in screen UV (a fraction of the
// visible screen), for an arrow key and for Shift + an arrow key
export const KEY_PAN_STEP = 0.02;
export const KEY_PAN_STEP_LARGE = 0.1;

// Unit screen directions; down is +v
const ARROWS = new Map<string, readonly [number, number]>([
  ["ArrowDown", [0, 1]],
  ["ArrowLeft", [-1, 0]],
  ["ArrowRight", [1, 0]],
  ["ArrowUp", [0, -1]],
]);

// The parts of a key press the crop looks at (a KeyboardEvent has them)
export interface CropKey {
  altKey: boolean;
  ctrlKey: boolean;
  key: string;
  metaKey: boolean;
  shiftKey: boolean;
}

// A pan is screen UV for panCrop, so the picture moves the way the arrow
// points, as if dragged
type CropKeyAction = "commit" | "cancel" | { deltaU: number; deltaV: number };

// What a key does to the crop: Enter keeps the new framing unless a focused
// control would act on it (Cancel or Reset must not commit), Escape puts it
// back unless a popup is closing, and an arrow key moves the picture unless
// a field or popup uses it (the zoom slider) or a modifier other than Shift
// makes it a browser or system shortcut. null leaves the key alone.
export const cropKeyAction = (
  { altKey, ctrlKey, key, metaKey, shiftKey }: CropKey,
  target: CropKeyTarget
): CropKeyAction | null => {
  if (key === "Escape") {
    return target === "popup" ? null : "cancel";
  }
  if (key === "Enter") {
    return target === "elsewhere" ? "commit" : null;
  }
  const arrow = ARROWS.get(key);
  if (
    !arrow ||
    target === "popup" ||
    target === "field" ||
    altKey ||
    ctrlKey ||
    metaKey
  ) {
    return null;
  }
  const step = shiftKey ? KEY_PAN_STEP_LARGE : KEY_PAN_STEP;
  return { deltaU: arrow[0] * step, deltaV: arrow[1] * step };
};
