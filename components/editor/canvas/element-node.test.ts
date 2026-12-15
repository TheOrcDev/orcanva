import { describe, expect, it } from "vitest";

import { drawsMockup } from "@/components/editor/canvas/element-node";
import { createMockupElement } from "@/lib/document/factories";
import { TEST_PHONE } from "@/lib/document/mockup-test-devices";

const PAGE = { height: 720, width: 1280 };
const mockup = createMockupElement(PAGE, TEST_PHONE, "picture", PAGE);

describe("which mockups mount their composite", () => {
  it("mounts a visible mockup with any opacity above 0%", () => {
    expect(drawsMockup(mockup)).toBe(true);
    expect(drawsMockup({ ...mockup, opacity: 0.01 })).toBe(true);
  });

  it("doesn't mount one that's hidden or at 0% opacity, so no export waits on it", () => {
    expect(drawsMockup({ ...mockup, visible: false })).toBe(false);
    expect(drawsMockup({ ...mockup, opacity: 0 })).toBe(false);
  });
});
