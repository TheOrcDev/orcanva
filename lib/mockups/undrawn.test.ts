import { describe, expect, it } from "vitest";

import {
  UndrawnMockupError,
  markMockupNode,
  mockupNodeProblem,
  mockupPictureState,
  mockupProblem,
  worstMockupProblem,
} from "@/lib/mockups/undrawn";

describe("mockupProblem", () => {
  it("is ready only once the composite was drawn with its picture", () => {
    expect(
      mockupProblem({ art: "ready", composite: "drawn", picture: "ready" })
    ).toBe(null);
    expect(
      mockupProblem({ art: "ready", composite: "pending", picture: "ready" })
    ).toBe("loading");
    expect(
      mockupProblem({ art: "ready", composite: "undrawn", picture: "ready" })
    ).toBe("undrawn");
  });

  it("waits on device art or a picture still loading", () => {
    expect(
      mockupProblem({ art: "loading", composite: "pending", picture: "ready" })
    ).toBe("loading");
    // The device with an empty screen, or the picture being replaced,
    // drawn meanwhile
    expect(
      mockupProblem({ art: "ready", composite: "drawn", picture: "loading" })
    ).toBe("loading");
  });

  it("fails on device art or a picture that failed", () => {
    expect(
      mockupProblem({ art: "error", composite: "pending", picture: "ready" })
    ).toBe("art-failed");
    expect(
      mockupProblem({ art: "error", composite: "pending", picture: "loading" })
    ).toBe("art-failed");
    // Its empty screen drew, but it isn't what the mockup shows
    expect(
      mockupProblem({ art: "ready", composite: "drawn", picture: "error" })
    ).toBe("picture-failed");
  });

  it("lets a mockup without a picture download as it is", () => {
    for (const art of ["loading", "ready", "error"] as const) {
      for (const composite of ["pending", "drawn", "undrawn"] as const) {
        expect(mockupProblem({ art, composite, picture: "none" })).toBe(null);
      }
    }
  });
});

describe("mockupPictureState", () => {
  it("is none without a picture, whatever the image says", () => {
    expect(
      mockupPictureState({ assigned: false, missing: false, status: "loading" })
    ).toBe("none");
  });

  it("follows the picture's image", () => {
    for (const status of ["loading", "ready", "error"] as const) {
      expect(
        mockupPictureState({ assigned: true, missing: false, status })
      ).toBe(status);
    }
  });

  it("fails a picture that's gone rather than wait for it", () => {
    expect(
      mockupPictureState({ assigned: true, missing: true, status: "loading" })
    ).toBe("error");
    // Already loaded: it still draws
    expect(
      mockupPictureState({ assigned: true, missing: true, status: "ready" })
    ).toBe("ready");
  });
});

describe("mockup node marks", () => {
  it("keeps the latest mark on a node, and clears it", () => {
    const node = {};
    expect(mockupNodeProblem(node)).toBe(null);
    markMockupNode(node, "loading");
    expect(mockupNodeProblem(node)).toBe("loading");
    markMockupNode(node, null);
    expect(mockupNodeProblem(node)).toBe(null);
    // A ref detaching
    expect(() => markMockupNode(null, "loading")).not.toThrow();
  });

  it("names the worst problem among a page's mockups", () => {
    expect(worstMockupProblem([null, null])).toBe(null);
    expect(worstMockupProblem([null, "loading", "undrawn"])).toBe("undrawn");
    expect(worstMockupProblem(["loading", "art-failed", "undrawn"])).toBe(
      "art-failed"
    );
    expect(worstMockupProblem(["picture-failed", "art-failed"])).toBe(
      "picture-failed"
    );
  });

  it("says why a download was refused", () => {
    const error = new UndrawnMockupError("picture-failed");
    expect(error.problem).toBe("picture-failed");
    expect(error.message).toMatch(/picture couldn't be loaded/u);
    expect(new UndrawnMockupError("undrawn").message).toMatch(
      /couldn't be drawn in this browser/u
    );
  });
});
