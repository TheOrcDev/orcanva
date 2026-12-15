import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import type { NextRequest } from "next/server";

import { signUpUrl } from "@/lib/auth/redirect";
import { getViewer } from "@/lib/auth/server";
import { insertNewDesign } from "@/lib/db/queries/new-design";
import { createMockupDocument } from "@/lib/document/factories";
import { findDevice } from "@/lib/mockups/catalog";
import {
  MOCKUPS_PATH,
  mockupDesignPath,
  newMockupDesignPath,
} from "@/lib/routes";

// "Use in a design" → "New design" on the mockups page: a private design
// the size of the device's art, white, with an empty mockup of it, opened
// with ?mockup= so the editor puts the stashed picture on it. Guests sign
// up first and come back here. A device this build doesn't ship (an old
// link) goes back to the mockups. Links to it are plain navigations, never
// prefetched, and robots.txt keeps crawlers out of /new.
export const GET = async (
  _request: NextRequest,
  context: RouteContext<"/new/mockup/[device]">
) => {
  const { device: id } = await context.params;
  const device = findDevice(id);
  if (!device) {
    redirect(MOCKUPS_PATH);
  }
  const viewer = await getViewer();
  if (!viewer) {
    redirect(signUpUrl(newMockupDesignPath(device.id)));
  }
  const designId = crypto.randomUUID();
  await insertNewDesign({
    document: createMockupDocument(device),
    id: designId,
    name: `${device.label} mockup`,
    ownerId: viewer.id,
    visibility: "private",
  });
  // Every page in the studio's sidebar layout lists the new design
  revalidatePath("/(studio)", "layout");
  redirect(mockupDesignPath(designId, device.id));
};
