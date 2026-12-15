// The properties panel during a crop or "Adjust picture": using any of its
// controls keeps the adjustment first (as a click outside it on the canvas
// does), so the control's change is an undo step of its own and Cancel
// can't take it back. The control that started the adjustment is marked,
// so pressing it or keeping focus on it (arrow keys pan) leaves it running.
export const STARTS_ADJUSTING = "data-starts-adjusting";

interface Closest {
  closest: (selector: string) => unknown;
}

const hasClosest = (target: unknown): target is Closest =>
  typeof target === "object" &&
  target !== null &&
  "closest" in target &&
  typeof target.closest === "function";

// Whether a pointer press or focus on `target`, inside the panel, ends an
// adjustment under way
export const endsAdjusting = (target: unknown): boolean =>
  !(hasClosest(target) && target.closest(`[${STARTS_ADJUSTING}]`) !== null);
