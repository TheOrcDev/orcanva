// Mockup canvases showing the device with an empty screen because their
// picture couldn't be drawn (neither the GPU nor the CPU could). The editor
// shows them so the element stays visible; a download fails instead of
// shipping one (renderPage's failOnUndrawnMockups).
const undrawn = new WeakSet<object>();

const UNDRAWN_MOCKUP_MESSAGE =
  "A mockup's picture couldn't be drawn in this browser.";

export class UndrawnMockupError extends Error {
  constructor() {
    super(UNDRAWN_MOCKUP_MESSAGE);
    this.name = "UndrawnMockupError";
  }
}

export const markMockupUndrawn = (canvas: object, isUndrawn: boolean) => {
  if (isUndrawn) {
    undrawn.add(canvas);
  } else {
    undrawn.delete(canvas);
  }
};

export const isUndrawnMockup = (image: unknown): boolean =>
  typeof image === "object" && image !== null && undrawn.has(image);
