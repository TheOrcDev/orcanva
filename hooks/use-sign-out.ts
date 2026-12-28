"use client";

import { useTransition } from "react";

import { toast } from "@/components/ui/toast";
import { STUDIO_PATH } from "@/lib/routes";

// Loaded on the way out: the account menu is on every marketing page, and the
// auth client is too big for their first load
const loadAuthClient = () => import("@/lib/auth/client");

// Signs out, then reloads the studio (or `then`) as a guest
export const useSignOut = (then: string = STUDIO_PATH) => {
  const [isPending, startTransition] = useTransition();

  const signOut = () => {
    startTransition(async () => {
      try {
        const { authClient } = await loadAuthClient();
        await authClient.signOut();
        // A full load, so nothing of this account stays on screen
        window.location.assign(then);
      } catch {
        toast.add({ title: "Couldn't sign you out", type: "error" });
      }
    });
  };

  return { isPending, signOut };
};
