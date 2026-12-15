// The mockup crop overlay's cursor: unmounting while the pointer is over
// the screen (Enter or Escape ends adjusting) must not leave "move" behind
import { describe, expect, it } from "vitest";

import { createStageCursor } from "@/lib/editor/stage-cursor";

const container = (cursor = "") => ({ style: { cursor } });

describe("createStageCursor", () => {
  it("puts the default back on reset after setting one", () => {
    const stage = container();
    const cursor = createStageCursor();
    cursor.set(stage, "move");
    expect(stage.style.cursor).toBe("move");
    cursor.reset();
    expect(stage.style.cursor).toBe("");
  });

  it("leaves the container alone on reset once the pointer left", () => {
    const stage = container();
    const cursor = createStageCursor();
    cursor.set(stage, "move");
    cursor.set(stage, "");
    stage.style.cursor = "grab";
    cursor.reset();
    expect(stage.style.cursor).toBe("grab");
  });

  it("doesn't undo a cursor someone else set since", () => {
    const stage = container();
    const cursor = createStageCursor();
    cursor.set(stage, "move");
    stage.style.cursor = "nwse-resize";
    cursor.reset();
    expect(stage.style.cursor).toBe("nwse-resize");
  });

  it("does nothing without a container", () => {
    const cursor = createStageCursor();
    cursor.set(null, "move");
    expect(() => cursor.reset()).not.toThrow();
  });
});
