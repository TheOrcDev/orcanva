import "server-only";
import { and, desc, eq, isNull, sql } from "drizzle-orm";

import type { StoredApiToken } from "@/lib/auth/api-token";
import { authUsers } from "@/lib/db/auth-schema";
import { getDb } from "@/lib/db/client";
import { apiTokens } from "@/lib/db/schema";

export interface ApiTokenListItem {
  id: string;
  name: string;
  prefix: string;
  createdAt: Date;
  lastUsedAt: Date | null;
}

export const listApiTokens = (userId: string): Promise<ApiTokenListItem[]> =>
  getDb()
    .select({
      createdAt: apiTokens.createdAt,
      id: apiTokens.id,
      lastUsedAt: apiTokens.lastUsedAt,
      name: apiTokens.name,
      prefix: apiTokens.prefix,
    })
    .from(apiTokens)
    .where(and(eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt)))
    .orderBy(desc(apiTokens.createdAt));

export const countActiveApiTokens = async (userId: string): Promise<number> => {
  const [row] = await getDb()
    .select({ count: sql<number>`count(*)::int`.mapWith(Number) })
    .from(apiTokens)
    .where(and(eq(apiTokens.userId, userId), isNull(apiTokens.revokedAt)));
  return row?.count ?? 0;
};

export const insertApiToken = async (input: {
  userId: string;
  name: string;
  tokenHash: string;
  prefix: string;
}): Promise<{ id: string; createdAt: Date }> => {
  const [row] = await getDb()
    .insert(apiTokens)
    .values({
      name: input.name,
      prefix: input.prefix,
      tokenHash: input.tokenHash,
      userId: input.userId,
    })
    .returning({ createdAt: apiTokens.createdAt, id: apiTokens.id });
  if (!row) {
    throw new Error("Couldn't create the token");
  }
  return row;
};

export const revokeApiToken = async (
  userId: string,
  id: string
): Promise<boolean> => {
  const [row] = await getDb()
    .update(apiTokens)
    .set({ revokedAt: new Date() })
    .where(
      and(
        eq(apiTokens.id, id),
        eq(apiTokens.userId, userId),
        isNull(apiTokens.revokedAt)
      )
    )
    .returning({ id: apiTokens.id });
  return row !== undefined;
};

export const findApiTokenByHash = async (
  tokenHash: string
): Promise<StoredApiToken | null> => {
  const [row] = await getDb()
    .select({
      id: apiTokens.id,
      revokedAt: apiTokens.revokedAt,
      tokenHash: apiTokens.tokenHash,
      userId: apiTokens.userId,
      userName: authUsers.name,
    })
    .from(apiTokens)
    .innerJoin(authUsers, eq(authUsers.id, apiTokens.userId))
    .where(eq(apiTokens.tokenHash, tokenHash))
    .limit(1);
  if (!row) {
    return null;
  }
  return {
    id: row.id,
    revokedAt: row.revokedAt,
    tokenHash: row.tokenHash,
    userId: row.userId,
    userName: row.userName,
  };
};

const TOUCH_INTERVAL_MS = 60_000;

// Bumps last_used_at at most once a minute so a busy agent isn't a write
// per tool call
export const touchApiToken = async (id: string): Promise<void> => {
  const cutoff = new Date(Date.now() - TOUCH_INTERVAL_MS);
  await getDb()
    .update(apiTokens)
    .set({ lastUsedAt: new Date() })
    .where(
      and(
        eq(apiTokens.id, id),
        sql`(${apiTokens.lastUsedAt} IS NULL OR ${apiTokens.lastUsedAt} < ${cutoff})`
      )
    );
};
