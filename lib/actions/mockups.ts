"use server";

import { desc, eq, or } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requireViewer } from "@/lib/auth/server";
import { getDb } from "@/lib/db/client";
import { sharedWith } from "@/lib/db/queries/designs";
import { insertNewDesign } from "@/lib/db/queries/new-design";
import { designs } from "@/lib/db/schema";
import { createMockupDocument } from "@/lib/document/factories";
import { findDevice } from "@/lib/mockups/catalog";
import { handoffDesignId } from "@/lib/mockups/handoff";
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

const createMockupDesignInput = z.object({
  deviceId: z.string().min(1).max(64),
  // The handoff's token (lib/mockups/handoff.ts), which keys the design
  handoff: z.uuid(),
});

// Whether the design `id` is there and the viewer's
const ownsDesign = async (id: string, viewerId: string): Promise<boolean> => {
  const [row] = await getDb()
    .select({ ownerId: designs.ownerId })
    .from(designs)
    .where(eq(designs.id, id))
    .limit(1);
  return row?.ownerId === viewerId;
};

// "Use in a design" → "New design": a private design the size of the
// device's art, white, with an empty mockup of it, for the editor to put
// the stashed picture on. A POST (a Server Action), not a link, so opening
// or reloading a URL never makes a design. The handoff's token keys it:
// the same viewer and token always name the same design, so a retry, a
// double click or a second request for one handoff opens the design the
// first one made instead of making another.
export const createMockupDesign = async (
  input: z.input<typeof createMockupDesignInput>
): Promise<{ id: string }> => {
  const { deviceId, handoff } = createMockupDesignInput.parse(input);
  const device = findDevice(deviceId);
  if (!device) {
    throw new Error("Unknown device");
  }
  const viewer = await requireViewer();
  const id = await handoffDesignId(viewer.id, handoff);
  if (await ownsDesign(id, viewer.id)) {
    return { id };
  }
  try {
    await insertNewDesign({
      document: createMockupDocument(device),
      id,
      name: `${device.label} mockup`,
      ownerId: viewer.id,
      visibility: "private",
    });
  } catch (error) {
    // Two requests for one handoff at once: the other one made it
    if (await ownsDesign(id, viewer.id)) {
      return { id };
    }
    throw error;
  }
  // Every page in the studio's sidebar layout lists the new design
  revalidatePath("/(studio)", "layout");
  return { id };
};
