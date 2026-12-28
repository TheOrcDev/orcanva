"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

import { UserMenu } from "@/components/auth/user-menu";
import type { UserMenuViewer } from "@/components/auth/user-menu";
import { afterLoad } from "@/components/landing/after-load";
import {
  loadedNavSession,
  loadNavSession,
} from "@/components/landing/load-nav-session";
import { buttonVariants } from "@/components/ui/button";
import { signInUrl } from "@/lib/auth/redirect";
import { STUDIO_PATH } from "@/lib/routes";
import { cn } from "@/lib/utils";

// The longest the account corner waits for the page's pictures, counted from
// hydration. The hero is normally painted by then: it's asked for before the
// scripts that hydrate the page.
const LOAD_LIMIT_MS = 1000;

// "Sign in" for guests, the account menu for everyone else; undefined while
// the session is still unknown
const AccountCorner = ({
  viewer,
}: {
  viewer: UserMenuViewer | null | undefined;
}) => {
  // Signing out leaves you on this page, as a guest
  const pathname = usePathname();

  if (viewer) {
    return <UserMenu size="lg" glow signOutTo={pathname} viewer={viewer} />;
  }

  // While the session loads, "Sign in" holds its space invisibly (hidden from
  // the tab order and assistive tech too), so a signed-in visitor never sees
  // it flash and a guest's nav doesn't shift when it appears
  const isPending = viewer === undefined;
  return (
    <Link
      href={signInUrl(STUDIO_PATH)}
      aria-hidden={isPending || undefined}
      tabIndex={isPending ? -1 : undefined}
      className={buttonVariants({
        className: cn("hidden sm:inline-flex", isPending && "invisible"),
        size: "lg",
        variant: "outline",
      })}
    >
      Sign in
    </Link>
  );
};

// Read in the browser so the marketing pages stay static. The auth client
// that reads the session is about 75 KB of script, so the first page loads it
// once it has painted; pages opened from there already have it.
export const NavAccount = () => {
  const [session, setSession] = useState(loadedNavSession);

  useEffect(() => {
    const current = loadedNavSession();
    if (current && current !== "failed") {
      return;
    }
    return afterLoad(async () => {
      setSession(await loadNavSession());
    }, LOAD_LIMIT_MS);
  }, []);

  // Without the script there's no session to read: offer "Sign in"
  if (!session || session === "failed") {
    return <AccountCorner viewer={session ? null : undefined} />;
  }
  return (
    <session.NavSession>
      {(viewer) => <AccountCorner viewer={viewer} />}
    </session.NavSession>
  );
};
