"use server";

import { refresh } from "next/cache";
import { z } from "zod";

import {
  MAX_API_TOKEN_NAME,
  MAX_API_TOKENS_PER_USER,
  createApiToken,
} from "@/lib/auth/api-token";
import { requireViewer } from "@/lib/auth/server";
import {
  countActiveApiTokens,
  insertApiToken,
  revokeApiToken as revokeStoredApiToken,
} from "@/lib/db/queries/api-tokens";

const tokenName = z.string().trim().min(1).max(MAX_API_TOKEN_NAME);
const tokenId = z.uuid();

export interface CreatedApiToken {
  id: string;
  name: string;
  prefix: string;
  token: string;
  createdAt: Date;
}

export const createPersonalApiToken = async (
  name: string
): Promise<CreatedApiToken> => {
  const parsed = tokenName.parse(name);
  const viewer = await requireViewer();
  const count = await countActiveApiTokens(viewer.id);
  if (count >= MAX_API_TOKENS_PER_USER) {
    throw new Error(
      `You can have at most ${MAX_API_TOKENS_PER_USER} API tokens`
    );
  }
  const minted = createApiToken();
  const row = await insertApiToken({
    name: parsed,
    prefix: minted.prefix,
    tokenHash: minted.tokenHash,
    userId: viewer.id,
  });
  refresh();
  return {
    createdAt: row.createdAt,
    id: row.id,
    name: parsed,
    prefix: minted.prefix,
    token: minted.token,
  };
};

export const revokePersonalApiToken = async (id: string): Promise<void> => {
  const parsed = tokenId.parse(id);
  const viewer = await requireViewer();
  const revoked = await revokeStoredApiToken(viewer.id, parsed);
  if (!revoked) {
    throw new Error("Token not found");
  }
  refresh();
};
