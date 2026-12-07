import { describe, expect, it } from "vitest";

import { COPY_SUFFIX, copyDesignName } from "@/lib/document/copy-name";

describe("copyDesignName", () => {
  it("uses the given name when there is one", () => {
    expect(copyDesignName("Old", "New thumbnail")).toBe("New thumbnail");
    expect(copyDesignName("Old", "  Trimmed  ")).toBe("Trimmed");
  });

  it("falls back to a copy suffix and stays within 120 characters", () => {
    expect(copyDesignName("Thumbnail", undefined)).toBe(
      `Thumbnail${COPY_SUFFIX}`
    );
    const long = "x".repeat(120);
    expect(copyDesignName(long, undefined).length).toBe(120);
    expect(copyDesignName(long, undefined).endsWith(COPY_SUFFIX)).toBe(true);
  });
});
