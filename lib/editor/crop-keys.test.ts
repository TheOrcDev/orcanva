import { describe, expect, it } from "vitest";

import { cropKeyAction } from "@/lib/editor/crop-keys";

describe("cropKeyAction", () => {
  it("commits on Enter only when no control would act on it", () => {
    expect(cropKeyAction("Enter", "elsewhere")).toBe("commit");
    // Enter on Cancel or Reset presses that button instead
    expect(cropKeyAction("Enter", "control")).toBeNull();
    expect(cropKeyAction("Enter", "popup")).toBeNull();
  });

  it("cancels on Escape, even from the toolbar, unless a popup is closing", () => {
    expect(cropKeyAction("Escape", "elsewhere")).toBe("cancel");
    expect(cropKeyAction("Escape", "control")).toBe("cancel");
    expect(cropKeyAction("Escape", "popup")).toBeNull();
  });

  it("leaves every other key alone, Space included", () => {
    for (const key of [" ", "Tab", "a", "ArrowLeft"]) {
      expect(cropKeyAction(key, "elsewhere")).toBeNull();
      expect(cropKeyAction(key, "control")).toBeNull();
    }
  });
});
