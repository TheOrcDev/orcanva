import "server-only";
import { and, eq, sql } from "drizzle-orm";

import { getDb } from "@/lib/db/client";
import { designVersions, designs } from "@/lib/db/schema";
import { removeDesignFiles } from "@/lib/storage/design-files";

export interface DeletedDesignFiles {
  thumbnailKey: string | null;
  versionKeys: string[];
}

// Owner only: never another user's design, and never a public one that
// isn't theirs (admins still use the gallery action for those).
export const deleteOwnedDesignForViewer = async (input: {
  designId: string;
  viewerId: string;
}): Promise<DeletedDesignFiles> => {
  const [row] = await getDb()
    .delete(designs)
    .where(
      and(eq(designs.id, input.designId), eq(designs.ownerId, input.viewerId))
    )
    .returning({
      thumbnailKey: designs.thumbnailKey,
      versionKeys: sql<string[] | null>`(
        SELECT array_agg(${designVersions.thumbnailKey})
        FROM ${designVersions}
        WHERE ${designVersions.designId} = ${designs.id}
          AND ${designVersions.thumbnailKey} IS NOT NULL
      )`,
    });
  if (!row) {
    throw new Error(
      `Design ${input.designId} not found (or not yours). delete_design only deletes designs you own.`
    );
  }
  return {
    thumbnailKey: row.thumbnailKey,
    versionKeys: row.versionKeys ?? [],
  };
};

export const deleteOwnedDesign = async (input: {
  designId: string;
  viewerId: string;
}): Promise<void> => {
  const files = await deleteOwnedDesignForViewer(input);
  await removeDesignFiles(files);
};
