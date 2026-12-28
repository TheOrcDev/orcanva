"use client";

import type { ReactNode } from "react";

import type { UserMenuViewer } from "@/components/auth/user-menu";
import { authClient } from "@/lib/auth/client";

// Reads the session and draws the account corner from it: null for a guest,
// undefined while it's on its way. Fetched by load-nav-session.ts: a static
// import would put the auth client back in every marketing page's first load.
export const NavSession = ({
  children,
}: {
  children: (viewer: UserMenuViewer | null | undefined) => ReactNode;
}) => {
  const { data, isPending } = authClient.useSession();
  const user = data?.user;
  if (user) {
    return children({
      email: user.email,
      image: user.image ?? null,
      name: user.name,
    });
  }
  return children(isPending ? undefined : null);
};
