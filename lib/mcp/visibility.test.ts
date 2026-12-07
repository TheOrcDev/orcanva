import { describe, expect, it } from "vitest";

import {
  createApiToken,
  hashApiToken,
  viewerForApiToken,
} from "@/lib/auth/api-token";
import { mayDeleteOwnedDesign, mayReadDesign } from "@/lib/mcp/visibility";

const OWNER = "8f1c0e1e-6c5d-4c71-9f7b-0b5a3a1d2e01";
const OTHER = "2b7d4c3a-1e9f-4a8b-b6c5-d4e3f2a1b0c9";

describe("mayReadDesign", () => {
  it("lets the owner read their private design", () => {
    expect(
      mayReadDesign({ ownerId: OWNER, visibility: "private" }, OWNER, false)
    ).toBe(true);
  });

  it("hides another user's private design from a token", () => {
    expect(
      mayReadDesign({ ownerId: OWNER, visibility: "private" }, OTHER, false)
    ).toBe(false);
  });

  it("lets a share or a public design through", () => {
    expect(
      mayReadDesign({ ownerId: OWNER, visibility: "private" }, OTHER, true)
    ).toBe(true);
    expect(
      mayReadDesign({ ownerId: OWNER, visibility: "public" }, OTHER, false)
    ).toBe(true);
  });

  it("a token for one user cannot read another user's private design", () => {
    const { token } = createApiToken();
    const viewer = viewerForApiToken(token, {
      id: "token-1",
      revokedAt: null,
      tokenHash: hashApiToken(token),
      userId: OTHER,
      userName: "Pat",
    });
    expect(viewer?.id).toBe(OTHER);
    expect(
      mayReadDesign(
        { ownerId: OWNER, visibility: "private" },
        viewer?.id ?? "",
        false
      )
    ).toBe(false);
  });
});

describe("mayDeleteOwnedDesign", () => {
  it("lets the owner delete their design", () => {
    expect(mayDeleteOwnedDesign({ ownerId: OWNER }, OWNER)).toBe(true);
  });

  it("refuses another user's design, even when it is public", () => {
    expect(mayDeleteOwnedDesign({ ownerId: OWNER }, OTHER)).toBe(false);
  });

  it("refuses ownerless public designs", () => {
    expect(mayDeleteOwnedDesign({ ownerId: null }, OWNER)).toBe(false);
  });

  it("a token for one user cannot delete another user's design", () => {
    const { token } = createApiToken();
    const viewer = viewerForApiToken(token, {
      id: "token-2",
      revokedAt: null,
      tokenHash: hashApiToken(token),
      userId: OTHER,
      userName: "Pat",
    });
    expect(mayDeleteOwnedDesign({ ownerId: OWNER }, viewer?.id ?? "")).toBe(
      false
    );
    expect(mayDeleteOwnedDesign({ ownerId: OTHER }, viewer?.id ?? "")).toBe(
      true
    );
  });
});
