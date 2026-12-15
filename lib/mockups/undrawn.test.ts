import { describe, expect, it } from "vitest";

import {
  UnreadyPageError,
  markMockupNode,
  markPhotoNode,
  mockupNodeProblem,
  mockupPictureState,
  mockupProblem,
  nodeProblem,
  photoProblem,
  worstProblem,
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
    expect(worstProblem([null, null])).toBe(null);
    expect(worstProblem([null, "loading", "undrawn"])).toBe("undrawn");
    expect(worstProblem(["loading", "art-failed", "undrawn"])).toBe(
      "art-failed"
    );
    expect(worstProblem(["picture-failed", "art-failed"])).toBe(
      "picture-failed"
    );
  });

  it("says why a download was refused", () => {
    const error = new UnreadyPageError("picture-failed");
    expect(error.problem).toBe("picture-failed");
    expect(error.message).toMatch(/picture couldn't be loaded/u);
    expect(new UnreadyPageError("undrawn").message).toMatch(
      /couldn't be drawn in this browser/u
    );
  });
});

describe("photo marks", () => {
  it("marks a photo still loading, and one failed or gone", () => {
    expect(photoProblem({ missing: false, status: "loading" })).toBe(
      "photo-loading"
    );
    expect(photoProblem({ missing: false, status: "error" })).toBe(
      "photo-failed"
    );
    // Gone: failed rather than waited for, as a mockup's picture
    expect(photoProblem({ missing: true, status: "loading" })).toBe(
      "photo-failed"
    );
  });

  it("leaves a photo that loaded unmarked, even if its asset is gone", () => {
    expect(photoProblem({ missing: false, status: "ready" })).toBe(null);
    expect(photoProblem({ missing: true, status: "ready" })).toBe(null);
  });

  it("keeps a photo's mark on its node beside the mockups' marks", () => {
    const placeholder = {};
    const mockup = {};
    markPhotoNode(placeholder, "photo-loading");
    markMockupNode(mockup, "loading");
    expect(nodeProblem(placeholder)).toBe("photo-loading");
    expect(nodeProblem(mockup)).toBe("loading");
    markPhotoNode(placeholder, null);
    expect(nodeProblem(placeholder)).toBe(null);
    expect(() => markPhotoNode(null, "photo-failed")).not.toThrow();
  });

  it("names a failed photo before anything loading, and says to retry a loading one", () => {
    expect(worstProblem(["loading", "photo-loading"])).toBe("loading");
    expect(worstProblem(["photo-loading", "undrawn"])).toBe("undrawn");
    expect(worstProblem(["loading", "photo-failed", "art-failed"])).toBe(
      "photo-failed"
    );
    const loading = new UnreadyPageError("photo-loading");
    expect(loading.problem).toBe("photo-loading");
    expect(loading.message).toBe(
      "A picture is still loading. Try again in a moment."
    );
    expect(new UnreadyPageError("photo-failed").message).toMatch(
      /picture couldn't be loaded/u
    );
  });
});
