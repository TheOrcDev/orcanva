import { describe, expect, it } from "vitest";

import { endsAdjusting, STARTS_ADJUSTING } from "@/lib/editor/panel-adjusting";

// A DOM element whose ancestors' attributes are `attributes`
const target = (...attributes: string[]) => ({
  closest: (selector: string) =>
    attributes.some((attribute) => selector === `[${attribute}]`) ? {} : null,
});

describe("endsAdjusting", () => {
  it("ends an adjustment for any other control in the panel", () => {
    expect(endsAdjusting(target())).toBe(true);
    expect(endsAdjusting(target("data-other"))).toBe(true);
  });

  it("leaves it running for the control that started it", () => {
    expect(endsAdjusting(target(STARTS_ADJUSTING))).toBe(false);
  });

  it("ends it for a target that isn't an element", () => {
    expect(endsAdjusting(null)).toBe(true);
    expect(endsAdjusting({})).toBe(true);
  });
});
