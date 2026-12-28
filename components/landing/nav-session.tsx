"use client";

import { useEffect } from "react";

import type { UserMenuViewer } from "@/components/auth/user-menu";
import { authClient } from "@/lib/auth/client";

// Reads the session and hands it to the account corner, undefined while it's
// still on its way. Loaded by nav-account.tsx: a static import would put the
// auth client back in every marketing page's first load.
export const NavSession = ({
  onChange,
}: {
  onChange: (viewer: UserMenuViewer | null | undefined) => void;
}) => {
  const { data, isPending } = authClient.useSession();
  const user = data?.user;
  const email = user?.email;
  const image = user?.image ?? null;
  const name = user?.name;

  useEffect(() => {
    if (email !== undefined && name !== undefined) {
      onChange({ email, image, name });
    } else {
      onChange(isPending ? undefined : null);
    }
  }, [email, image, isPending, name, onChange]);

  return null;
};
