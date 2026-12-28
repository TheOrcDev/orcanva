import "server-only";
import { and, eq, sql } from "drizzle-orm";

import type { Visibility } from "@/lib/auth/access";
import { getDb } from "@/lib/db/client";
import { ownTemplate } from "@/lib/db/queries/designs";
import { duplicateDesignForViewer } from "@/lib/db/queries/duplicate";
import { designs } from "@/lib/db/schema";
import { numberedDesignName } from "@/lib/document/copy-name";

// Marks or unmarks a design as one of its owner's templates. Nobody else
// may, people it's shared with included, and a design a guest made has no
// owner, so it never can be one. False when no row matched. It isn't an
// edit, so the design keeps its place in the galleries.
export const setOwnTemplate = async (input: {
  designId: string;
  isTemplate: boolean;
  viewerId: string;
}): Promise<boolean> => {
  const rows = await getDb()
    .update(designs)
    .set({ isTemplate: input.isTemplate })
    .where(
      and(eq(designs.id, input.designId), eq(designs.ownerId, input.viewerId))
    )
    .returning({ id: designs.id });
  return rows.length > 0;
};

// Enough of a long name to find the ones numbered after it
const NAME_PREFIX_LENGTH = 100;

// A new design with everything on one of the viewer's own templates.
// It's a full copy, and photos point at uploads, which outlive the designs
// that show them: changing or deleting the template never reaches it.
export const startFromOwnTemplate = async (input: {
  name?: string;
  templateId: string;
  viewerId: string;
  visibility: Visibility;
}): Promise<{ id: string }> => {
  const db = getDb();
  const [template] = await db
    .select({ name: designs.name })
    .from(designs)
    .where(and(eq(designs.id, input.templateId), ownTemplate(input.viewerId)))
    .limit(1);
  if (!template) {
    throw new Error("Template not found");
  }
  const similar = input.name
    ? []
    : await db
        .select({ name: designs.name })
        .from(designs)
        .where(
          and(
            eq(designs.ownerId, input.viewerId),
            sql`starts_with(${designs.name}, ${template.name.slice(0, NAME_PREFIX_LENGTH)})`
          )
        );
  return duplicateDesignForViewer({
    allowed: ownTemplate(input.viewerId),
    name:
      input.name ??
      numberedDesignName(
        template.name,
        similar.map((design) => design.name)
      ),
    sourceId: input.templateId,
    viewerId: input.viewerId,
    visibility: input.visibility,
  });
};
