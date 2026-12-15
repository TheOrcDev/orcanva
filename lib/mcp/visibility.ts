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
