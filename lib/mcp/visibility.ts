import { roleFor } from "@/lib/auth/access";
import type { Visibility } from "@/lib/auth/access";

// Whether the MCP actor may open this design: the same rule the editor
// uses (own, shared, or public). A token for one account never sees
// another account's private design.
export const mayReadDesign = (
  design: { ownerId: string | null; visibility: Visibility },
  viewerId: string,
  isShared: boolean
): boolean => roleFor(design, viewerId, isShared) !== null;

// delete_design is stricter than the gallery: only the owner, never a
// public design owned by someone else, and never an ownerless one.
export const mayDeleteOwnedDesign = (
  design: { ownerId: string | null },
  viewerId: string
): boolean => design.ownerId === viewerId;
