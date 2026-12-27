import { describe, expect, it } from "vitest";

import {
  COPY_SUFFIX,
  copyDesignName,
  numberedDesignName,
} from "@/lib/document/copy-name";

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

describe("numberedDesignName", () => {
  it("takes the first free number", () => {
    expect(numberedDesignName("Face", ["Face"])).toBe("Face (1)");
    expect(numberedDesignName("Face", ["Face", "Face (1)", "Face (3)"])).toBe(
      "Face (2)"
    );
  });

  it("stays within 120 characters and still finds a free name", () => {
    const long = "x".repeat(120);
    const first = numberedDesignName(long, [long]);
    const second = numberedDesignName(long, [long, first]);
    expect(first).toHaveLength(120);
    expect(second).toHaveLength(120);
    expect(second.endsWith(" (2)")).toBe(true);
  });
});
