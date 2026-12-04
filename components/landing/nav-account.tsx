"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { UserMenu } from "@/components/auth/user-menu";
import { buttonVariants } from "@/components/ui/button";
import { authClient } from "@/lib/auth/client";
import { signInUrl } from "@/lib/auth/redirect";
import { STUDIO_PATH } from "@/lib/routes";
import { cn } from "@/lib/utils";

// Read in the browser so the marketing pages stay static: "Sign in" for
// guests, the account menu once a session turns up
export const NavAccount = () => {
  const { data, isPending } = authClient.useSession();
  const user = data?.user;
  // Signing out leaves you on this page, as a guest
  const pathname = usePathname();

  if (user) {
    return (
      <UserMenu
        size="lg"
        glow
        signOutTo={pathname}
        viewer={{
          email: user.email,
          image: user.image ?? null,
          name: user.name,
        }}
      />
    );
  }

  // While the session loads, "Sign in" holds its space invisibly (hidden from
  // the tab order and assistive tech too), so a signed-in visitor never sees
  // it flash and a guest's nav doesn't shift when it appears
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
