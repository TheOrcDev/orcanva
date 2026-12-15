"use server";

import { desc, eq, or } from "drizzle-orm";

import { requireViewer } from "@/lib/auth/server";
import { getDb } from "@/lib/db/client";
import { sharedWith } from "@/lib/db/queries/designs";
import { designs } from "@/lib/db/schema";
import { storageUrl } from "@/lib/storage/keys";

// Server Actions are public endpoints: each one checks the session itself

// A design the mockups page can put a mockup in
export interface MockupTarget {
  id: string;
  name: string;
  width: number;
  height: number;
  thumbnailUrl: string | null;
}

// How many of the viewer's designs "Use in a design" offers
const RECENT_DESIGNS = 12;

// The viewer's newest designs they can edit: their own and the ones shared
// with them. Public designs by others are editable too, but they're not
// "yours", so they stay out of the list. Read-only.
export const listMockupTargets = async (): Promise<MockupTarget[]> => {
  const viewer = await requireViewer();
  const rows = await getDb()
    .select({
      height: designs.height,
      id: designs.id,
      name: designs.name,
      thumbnailKey: designs.thumbnailKey,
      width: designs.width,
    })
    .from(designs)
    .where(or(eq(designs.ownerId, viewer.id), sharedWith(viewer.id)))
    .orderBy(desc(designs.updatedAt))
    .limit(RECENT_DESIGNS);
  return rows.map(({ thumbnailKey, ...row }) => ({
    ...row,
    thumbnailUrl: thumbnailKey ? storageUrl(thumbnailKey) : null,
  }));
};
