import "server-only";
import { and, eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { designVersions, designs } from "@/lib/db/schema";
import { removeDesignFiles } from "@/lib/storage/design-files";

// The deleted design's version pictures. Drizzle writes the columns of a
// RETURNING list without their table, so `${designVersions.designId} =
// ${designs.id}` came out as `"design_id" = "id"`, which inside this
// subquery means design_versions.id: it matched nothing, and every version
// picture stayed in storage. Each column here names its table instead.
const versionKeysOfDeleted = sql<string[] | null>`(
  SELECT array_agg(versions.thumbnail_key)
  FROM ${designVersions} AS versions
  WHERE versions.design_id = ${designs}.id
    AND versions.thumbnail_key IS NOT NULL
)`;

// Deletes one design when `allowed` holds for its row, then its files. The
// editor's delete and MCP's delete_design both come through here, so they
// clean up the same way. Its pages, elements, versions, comments, mentions,
// shares and presence go with it: each of those tables references designs
// ON DELETE CASCADE. RETURNING runs before the cascade, so it still sees the
// versions' pictures. False when no row matched: missing, or not this
// viewer's to delete.
export const deleteDesignWhere = async (
  designId: string,
  allowed: SQL | undefined
): Promise<boolean> => {
  // Fail closed: without a condition the WHERE would match anyone's design
  if (!allowed) {
    throw new Error("Deleting a design needs an access condition");
  }
  const [row] = await getDb()
    .delete(designs)
    .where(and(eq(designs.id, designId), allowed))
    .returning({
      thumbnailKey: designs.thumbnailKey,
      versionKeys: versionKeysOfDeleted,
    });
  if (!row) {
    return false;
  }
  await removeDesignFiles({
    thumbnailKey: row.thumbnailKey,
    versionKeys: row.versionKeys ?? [],
  });
  return true;
};

// delete_design: the owner only. Stricter than the editor, where an admin
// may also take down a public design. `=` never matches a NULL owner, so a
// design a guest made (it has none) can't be deleted this way either.
export const deleteOwnedDesign = async (input: {
  designId: string;
  viewerId: string;
}): Promise<void> => {
  const deleted = await deleteDesignWhere(
    input.designId,
    eq(designs.ownerId, input.viewerId)
  );
  if (!deleted) {
    throw new Error(
      `Design ${input.designId} not found (or not yours). delete_design only deletes designs you own.`
    );
  }
};
