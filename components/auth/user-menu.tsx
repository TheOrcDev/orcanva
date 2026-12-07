"use client";

import {
  RiKey2Line,
  RiLogoutBoxRLine,
  RiSettings3Line,
  RiUserLine,
} from "@remixicon/react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useSignOut } from "@/hooks/use-sign-out";
import { signInUrl } from "@/lib/auth/redirect";
import { initials } from "@/lib/collab/identity";
import { SETTINGS_API_TOKENS_PATH, SETTINGS_PATH } from "@/lib/routes";

export interface UserMenuViewer {
  name: string;
  email: string;
  image: string | null;
}

export const UserAvatar = ({
  viewer,
  size,
  glow,
  className,
}: {
  viewer: Pick<UserMenuViewer, "name" | "image">;
  size?: "sm" | "default" | "lg";
  glow?: boolean;
  className?: string;
}) => (
  <Avatar size={size} glow={glow} className={className}>
    {viewer.image ? <AvatarImage src={viewer.image} alt="" /> : null}
    <AvatarFallback>{initials(viewer.name)}</AvatarFallback>
  </Avatar>
);

// "Sign in" for guests; the account, settings and sign-out for everyone else.
// `size="lg"` fits the trigger to a `lg` button, `glow` lights the avatar up
// on hover, focus and open; `signOutTo` is where signing out lands (the
// studio by default)
export const UserMenu = ({
  viewer,
  size = "default",
  glow = false,
  signOutTo,
}: {
  viewer: UserMenuViewer | null;
  size?: "default" | "lg";
  glow?: boolean;
  signOutTo?: string;
}) => {
  const pathname = usePathname();
  const { isPending, signOut } = useSignOut(signOutTo);

  if (!viewer) {
    return (
      <Button variant="outline" render={<Link href={signInUrl(pathname)} />}>
        <RiUserLine data-icon="inline-start" />
        Sign in
      </Button>
    );
  }

  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        render={
          <Button
            variant="ghost"
            size={size === "lg" ? "icon-lg" : "icon"}
            aria-label={`Account: ${viewer.name}`}
          />
        }
      >
        <UserAvatar
          viewer={viewer}
          size={size === "lg" ? "lg" : "sm"}
          glow={glow}
        />
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuGroup>
          <DropdownMenuLabel>
            <span className="block truncate">{viewer.name}</span>
            <span className="text-muted-foreground block truncate font-normal">
              {viewer.email}
            </span>
          </DropdownMenuLabel>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem render={<Link href={SETTINGS_PATH} />}>
            <RiSettings3Line />
            Settings
          </DropdownMenuItem>
          <DropdownMenuItem render={<Link href={SETTINGS_API_TOKENS_PATH} />}>
            <RiKey2Line />
            API tokens
          </DropdownMenuItem>
          <DropdownMenuItem disabled={isPending} onClick={signOut}>
            <RiLogoutBoxRLine />
            Sign out
          </DropdownMenuItem>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};
