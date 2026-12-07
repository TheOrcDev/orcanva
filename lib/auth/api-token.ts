import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

// Personal API tokens for the hosted MCP server. `orc_` plus 32 random
// bytes as base64url. Only the SHA-256 is stored, so the database alone
// can't impersonate anyone.
export const API_TOKEN_PREFIX = "orc_";
export const API_TOKEN_BYTES = 32;
// `orc_` plus the first 8 characters of the secret, for lists
export const API_TOKEN_DISPLAY_PREFIX_LENGTH = API_TOKEN_PREFIX.length + 8;
export const MAX_API_TOKEN_NAME = 60;
export const MAX_API_TOKENS_PER_USER = 20;

// 32 bytes of base64url is 43 characters; "32+" so 43 or more
const TOKEN_SECRET = /^[\w-]{43,}$/u;

export const hashApiToken = (token: string): string =>
  createHash("sha256").update(token).digest("hex");

export const isApiToken = (value: string): boolean =>
  value.startsWith(API_TOKEN_PREFIX) &&
  TOKEN_SECRET.test(value.slice(API_TOKEN_PREFIX.length));

export const createApiToken = (): {
  token: string;
  tokenHash: string;
  prefix: string;
} => {
  const secret = randomBytes(API_TOKEN_BYTES).toString("base64url");
  const token = `${API_TOKEN_PREFIX}${secret}`;
  return {
    prefix: token.slice(0, API_TOKEN_DISPLAY_PREFIX_LENGTH),
    token,
    tokenHash: hashApiToken(token),
  };
};

export const apiTokenHashEquals = (
  token: string,
  tokenHash: string
): boolean => {
  const actual = hashApiToken(token);
  if (actual.length !== tokenHash.length) {
    return false;
  }
  return timingSafeEqual(Buffer.from(actual), Buffer.from(tokenHash));
};

export interface StoredApiToken {
  id: string;
  tokenHash: string;
  revokedAt: Date | null;
  userId: string;
  userName: string;
}

export interface ApiTokenViewer {
  id: string;
  name: string;
  tokenId: string;
}

// Resolves a presented token against a stored row. Missing, revoked, or
// mismatched hashes all look the same: no viewer.
export const viewerForApiToken = (
  token: string,
  row: StoredApiToken | null
): ApiTokenViewer | null => {
  if (!(row && isApiToken(token))) {
    return null;
  }
  if (row.revokedAt) {
    return null;
  }
  if (!apiTokenHashEquals(token, row.tokenHash)) {
    return null;
  }
  return { id: row.userId, name: row.userName, tokenId: row.id };
};

export const bearerTokenOf = (header: string | null): string | null => {
  if (!header) {
    return null;
  }
  const match = /^Bearer\s+(?<token>\S+)/iu.exec(header.trim());
  return match?.groups?.token ?? null;
};
