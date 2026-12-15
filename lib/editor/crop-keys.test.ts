import { describe, expect, it } from "vitest";

import {
  cropKeyAction,
  KEY_PAN_STEP,
  KEY_PAN_STEP_LARGE,
} from "@/lib/editor/crop-keys";
import type { CropKey, CropKeyTarget } from "@/lib/editor/crop-keys";
import { panCrop } from "@/lib/mockups/placement";

const press = (key: string, modifiers: Partial<CropKey> = {}): CropKey => ({
  altKey: false,
  ctrlKey: false,
  key,
  metaKey: false,
  shiftKey: false,
  ...modifiers,
});

const TARGETS: CropKeyTarget[] = ["popup", "field", "control", "elsewhere"];

describe("cropKeyAction", () => {
  it("commits on Enter only when no control would act on it", () => {
    expect(cropKeyAction(press("Enter"), "elsewhere")).toBe("commit");
    // Enter on Cancel or Reset presses that button instead
    expect(cropKeyAction(press("Enter"), "control")).toBeNull();
    expect(cropKeyAction(press("Enter"), "field")).toBeNull();
    expect(cropKeyAction(press("Enter"), "popup")).toBeNull();
  });

  it("cancels on Escape, even from the toolbar, unless a popup is closing", () => {
    expect(cropKeyAction(press("Escape"), "elsewhere")).toBe("cancel");
    expect(cropKeyAction(press("Escape"), "control")).toBe("cancel");
    expect(cropKeyAction(press("Escape"), "field")).toBe("cancel");
    expect(cropKeyAction(press("Escape"), "popup")).toBeNull();
  });

  it("leaves every other key alone, Space included", () => {
    for (const key of [" ", "Tab", "a", "toString", "Home"]) {
      for (const target of TARGETS) {
        expect(cropKeyAction(press(key), target)).toBeNull();
      }
    }
  });

  it("pans the picture the way an arrow points, from the canvas or a toolbar button", () => {
    for (const target of ["elsewhere", "control"] as const) {
      expect(cropKeyAction(press("ArrowLeft"), target)).toEqual({
        deltaU: -KEY_PAN_STEP,
        deltaV: 0,
      });
      expect(cropKeyAction(press("ArrowRight"), target)).toEqual({
        deltaU: KEY_PAN_STEP,
        deltaV: 0,
      });
      expect(cropKeyAction(press("ArrowUp"), target)).toEqual({
        deltaU: 0,
        deltaV: -KEY_PAN_STEP,
      });
      expect(cropKeyAction(press("ArrowDown"), target)).toEqual({
        deltaU: 0,
        deltaV: KEY_PAN_STEP,
      });
    }
  });

  it("pans further with Shift", () => {
    expect(
      cropKeyAction(press("ArrowRight", { shiftKey: true }), "elsewhere")
    ).toEqual({ deltaU: KEY_PAN_STEP_LARGE, deltaV: 0 });
    expect(KEY_PAN_STEP_LARGE).toBeGreaterThan(KEY_PAN_STEP);
  });

  it("leaves arrows to the zoom slider, fields and popups", () => {
    for (const target of ["field", "popup"] as const) {
      for (const key of ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"]) {
        expect(cropKeyAction(press(key), target)).toBeNull();
        expect(
          cropKeyAction(press(key, { shiftKey: true }), target)
        ).toBeNull();
      }
    }
  });

  it("leaves arrows with Alt, Ctrl or Cmd to the browser", () => {
    for (const modifier of ["altKey", "ctrlKey", "metaKey"] as const) {
      expect(
        cropKeyAction(press("ArrowLeft", { [modifier]: true }), "elsewhere")
      ).toBeNull();
    }
  });

  it("moves the picture by a fixed fraction of the visible screen", () => {
    // Zoomed in, off-centre: the screen shows 40% x 50% of the photo
    const crop = { height: 0.5, width: 0.4, x: 0.3, y: 0.2 };
    const right = cropKeyAction(press("ArrowRight"), "elsewhere");
    const down = cropKeyAction(
      press("ArrowDown", { shiftKey: true }),
      "elsewhere"
    );
    if (
      !(right && typeof right === "object" && down && typeof down === "object")
    ) {
      throw new Error("expected pans");
    }
    // The photo point at the screen's middle ends up a step to the right
    const across = panCrop(crop, right.deltaU, right.deltaV);
    expect(across.x + (0.5 + KEY_PAN_STEP) * across.width).toBeCloseTo(
      crop.x + 0.5 * crop.width
    );
    expect(across.y).toBe(crop.y);
    // ...and a big step down, its size unchanged
    const lower = panCrop(crop, down.deltaU, down.deltaV);
    expect(lower.y + (0.5 + KEY_PAN_STEP_LARGE) * lower.height).toBeCloseTo(
      crop.y + 0.5 * crop.height
    );
    expect(lower.width).toBe(crop.width);
    expect(lower.height).toBe(crop.height);
  });
});
