"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import type { ComponentProps, ComponentType } from "react";

import { UserMenu } from "@/components/auth/user-menu";
import type { UserMenuViewer } from "@/components/auth/user-menu";
import { afterLoad } from "@/components/landing/after-load";
import type { NavSession } from "@/components/landing/nav-session";
import { buttonVariants } from "@/components/ui/button";
import { signInUrl } from "@/lib/auth/redirect";
import { STUDIO_PATH } from "@/lib/routes";
import { cn } from "@/lib/utils";

const loadNavSession = () => import("@/components/landing/nav-session");

// Read in the browser so the marketing pages stay static: "Sign in" for
// guests, the account menu once a session turns up. The auth client that
// reads it is about 75 KB of script, so it loads after the page instead of
// racing its first paint.
export const NavAccount = () => {
  const [session, setSession] = useState<{
    NavSession: ComponentType<ComponentProps<typeof NavSession>>;
  } | null>(null);
  // Undefined until the session is known
  const [viewer, setViewer] = useState<UserMenuViewer | null>();
  // Signing out leaves you on this page, as a guest
  const pathname = usePathname();

  useEffect(
    () =>
      afterLoad(async () => {
        try {
          setSession(await loadNavSession());
        } catch {
          // Without the script there's no session to read: offer "Sign in"
          setViewer(null);
        }
      }),
    []
  );

  // While the session loads, "Sign in" holds its space invisibly (hidden from
  // the tab order and assistive tech too), so a signed-in visitor never sees
  // it flash and a guest's nav doesn't shift when it appears
  const isPending = viewer === undefined;

  return (
    <>
      {session ? <session.NavSession onChange={setViewer} /> : null}
      {viewer ? (
        <UserMenu size="lg" glow signOutTo={pathname} viewer={viewer} />
      ) : (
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
      )}
    </>
  );
};
