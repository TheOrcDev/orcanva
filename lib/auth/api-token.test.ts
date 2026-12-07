import { describe, expect, it } from "vitest";

import {
  API_TOKEN_PREFIX,
  apiTokenHashEquals,
  bearerTokenOf,
  createApiToken,
  hashApiToken,
  isApiToken,
  viewerForApiToken,
} from "@/lib/auth/api-token";
import type { StoredApiToken } from "@/lib/auth/api-token";

const USER = "8f1c0e1e-6c5d-4c71-9f7b-0b5a3a1d2e01";
const OTHER = "2b7d4c3a-1e9f-4a8b-b6c5-d4e3f2a1b0c9";

const stored = (
  token: string,
  extra: Partial<StoredApiToken> = {}
): StoredApiToken => ({
  id: "token-1",
  revokedAt: null,
  tokenHash: hashApiToken(token),
  userId: USER,
  userName: "Jay",
  ...extra,
});

describe("API tokens", () => {
  it("makes a fresh orc_ token each time, stored only as a hash", () => {
    const first = createApiToken();
    const second = createApiToken();
    expect(first.token).not.toBe(second.token);
    expect(isApiToken(first.token)).toBe(true);
    expect(first.token.startsWith(API_TOKEN_PREFIX)).toBe(true);
    expect(first.prefix).toBe(first.token.slice(0, first.prefix.length));
    expect(first.tokenHash).toBe(hashApiToken(first.token));
    expect(first.tokenHash).not.toContain(first.token);
    expect(first.tokenHash).toMatch(/^[0-9a-f]{64}$/u);
    expect(first.token.includes(first.tokenHash)).toBe(false);
  });

  it("refuses anything that isn't a token", () => {
    for (const value of [
      "",
      "orc_",
      "orc_abc",
      "secret",
      `${"a".repeat(47)}`,
    ]) {
      expect(isApiToken(value)).toBe(false);
    }
  });

  it("compares hashes without the plaintext living in the hash", () => {
    const { token, tokenHash } = createApiToken();
    expect(apiTokenHashEquals(token, tokenHash)).toBe(true);
    expect(apiTokenHashEquals(`${token}x`, tokenHash)).toBe(false);
  });
});

describe("viewerForApiToken", () => {
  it("resolves a live token to its owning user", () => {
    const { token } = createApiToken();
    expect(viewerForApiToken(token, stored(token))).toEqual({
      id: USER,
      name: "Jay",
      tokenId: "token-1",
    });
  });

  it("refuses a missing, revoked, or mismatched token", () => {
    const { token } = createApiToken();
    const other = createApiToken();
    expect(viewerForApiToken(token, null)).toBeNull();
    expect(
      viewerForApiToken(token, stored(token, { revokedAt: new Date() }))
    ).toBeNull();
    expect(viewerForApiToken(token, stored(other.token))).toBeNull();
  });

  it("never yields a different account than the row's user", () => {
    const { token } = createApiToken();
    const viewer = viewerForApiToken(token, stored(token, { userId: USER }));
    expect(viewer?.id).toBe(USER);
    expect(viewer?.id).not.toBe(OTHER);
  });
});

describe("bearerTokenOf", () => {
  it("reads a Bearer token and ignores anything else", () => {
    const { token } = createApiToken();
    expect(bearerTokenOf(`Bearer ${token}`)).toBe(token);
    expect(bearerTokenOf(`bearer ${token}`)).toBe(token);
    expect(bearerTokenOf(token)).toBeNull();
    expect(bearerTokenOf("Bearer")).toBeNull();
    expect(bearerTokenOf(null)).toBeNull();
  });
});
