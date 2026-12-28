"use client";

import {
  RiGlobalLine,
  RiLayoutMasonryLine,
  RiLockLine,
  RiTeamLine,
} from "@remixicon/react";
import Link from "next/link";
import { usePathname } from "next/navigation";

import {
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  MY_TEMPLATES_PATH,
  PRIVATE_DESIGNS_PATH,
  PUBLIC_DESIGNS_PATH,
  SHARED_DESIGNS_PATH,
} from "@/lib/routes";

const PAGES = [
  { href: PRIVATE_DESIGNS_PATH, icon: RiLockLine, label: "Private" },
  { href: PUBLIC_DESIGNS_PATH, icon: RiGlobalLine, label: "Public" },
  { href: SHARED_DESIGNS_PATH, icon: RiTeamLine, label: "Shared with you" },
] as const;

const MY_TEMPLATES = {
  href: MY_TEMPLATES_PATH,
  icon: RiLayoutMasonryLine,
  label: "My templates",
} as const;

// The galleries: each design is on Private or Public, by its visibility.
// Shared with you lists others' designs shared with the viewer, either way.
// My templates, for accounts only, lists the designs of theirs they marked.
export const StudioNav = ({ signedIn }: { signedIn: boolean }) => {
  const pathname = usePathname();
  const { setOpenMobile } = useSidebar();

  return (
    <SidebarGroup>
      <SidebarGroupLabel>Designs</SidebarGroupLabel>
      <SidebarGroupContent>
        <SidebarMenu>
          {(signedIn ? [...PAGES, MY_TEMPLATES] : PAGES).map((page) => {
            const isActive = pathname === page.href;
            return (
              <SidebarMenuItem key={page.href}>
                <SidebarMenuButton
                  isActive={isActive}
                  tooltip={page.label}
                  render={
                    <Link
                      href={page.href}
                      aria-current={isActive ? "page" : undefined}
                      // On phones the sidebar covers the page it opens
                      onClick={() => setOpenMobile(false)}
                    />
                  }
                >
                  <page.icon />
                  <span>{page.label}</span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            );
          })}
        </SidebarMenu>
      </SidebarGroupContent>
    </SidebarGroup>
  );
};
