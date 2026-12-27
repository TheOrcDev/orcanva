import "server-only";
import { and, eq, sql } from "drizzle-orm";
import type { SQL } from "drizzle-orm";

import type { Visibility } from "@/lib/auth/access";
import { getDb } from "@/lib/db/client";
import { pagesOrLegacy, visibleTo } from "@/lib/db/queries/designs";
import { designElements, designPages, designs } from "@/lib/db/schema";
import { copyDesignName } from "@/lib/document/copy-name";
import { MOCKUPS_VERSION, firstPageIdOf } from "@/lib/document/pages";
import { thumbnailKey } from "@/lib/storage/keys";
import { copyObject } from "@/lib/storage/s3";

// A full copy (pages, elements, preview) of a design the viewer can open,
// owned by them and private unless asked otherwise. Version history stays with the original, and
// so does being a template. `allowed` narrows which designs may be copied.
export const duplicateDesignForViewer = async (input: {
  sourceId: string;
  viewerId: string;
  name?: string;
  allowed?: SQL;
  visibility?: Visibility;
}): Promise<{ id: string }> => {
  const db = getDb();
  const [source] = await db
    .select()
    .from(designs)
    .where(
      and(
        eq(designs.id, input.sourceId),
        visibleTo(input.viewerId),
        input.allowed
      )
    )
    .limit(1);
  if (!source) {
    throw new Error(
      `Design ${input.sourceId} not found (or not yours); see list_designs`
    );
  }

  const pages = pagesOrLegacy(
    source,
    await db
      .select({
        background: designPages.background,
        id: designPages.id,
        position: designPages.position,
      })
      .from(designPages)
      .where(eq(designPages.designId, input.sourceId))
  );
  const firstId = pages[0]?.id ?? firstPageIdOf(input.sourceId);
  const copy = { id: crypto.randomUUID() };
  const name = copyDesignName(source.name, input.name);

  await db.batch([
    db.insert(designs).values({
      background: source.background,
      height: source.height,
      id: copy.id,
      name,
      ownerId: input.viewerId,
      version: source.version,
      visibility: input.visibility ?? "private",
      width: source.width,
    }),
    db.insert(designPages).values(
      pages.map((page) => ({
        background: page.background,
        designId: copy.id,
        id: page.id,
        position: page.position,
      }))
    ),
    db.insert(designElements).select(
      db
        .select({
          data: designElements.data,
          designId: sql<string>`${copy.id}::uuid`.as("design_id"),
          id: designElements.id,
          pageId:
            sql<string>`COALESCE(${designElements.pageId}, ${firstId})`.as(
              "page_id"
            ),
          position: designElements.position,
          updatedAt: designElements.updatedAt,
          updatedBy: sql<string | null>`null`.as("updated_by"),
        })
        .from(designElements)
        .where(eq(designElements.designId, input.sourceId))
    ),
    // The source's version was read before the batch, so a mockup someone
    // added since can be in the copy: raise the copy's version from the rows
    // it got, in the same transaction (MOCKUPS_VERSION)
    db
      .update(designs)
      .set({ version: sql`GREATEST(${designs.version}, ${MOCKUPS_VERSION})` })
      .where(
        and(
          eq(designs.id, copy.id),
          sql`EXISTS (
            SELECT 1 FROM ${designElements}
            WHERE ${designElements.designId} = ${copy.id}::uuid
              AND ${designElements.data}->>'type' = 'mockup'
          )`
        )
      ),
  ]);

  if (source.thumbnailKey) {
    const key = thumbnailKey(copy.id);
    try {
      await copyObject(source.thumbnailKey, key);
      await db
        .update(designs)
        .set({ thumbnailKey: key })
        .where(eq(designs.id, copy.id));
    } catch {
      // The editor regenerates a preview on first open
    }
  }

  return { id: copy.id };
};
