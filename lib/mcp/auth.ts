import "server-only";
import {
  bearerTokenOf,
  hashApiToken,
  isApiToken,
  viewerForApiToken,
} from "@/lib/auth/api-token";
import type { ApiTokenViewer } from "@/lib/auth/api-token";
import { findApiTokenByHash } from "@/lib/db/queries/api-tokens";

export const authenticateApiToken = async (
  request: Request
): Promise<ApiTokenViewer | null> => {
  const token = bearerTokenOf(request.headers.get("authorization"));
  if (!(token && isApiToken(token))) {
    return null;
  }
  const row = await findApiTokenByHash(hashApiToken(token));
  return viewerForApiToken(token, row);
};
