"use client";

import { RiArrowDownSLine, RiEqualizerLine } from "@remixicon/react";
import { useEffect, useRef } from "react";

import { TABS } from "@/components/editor/editor-sidebar";
import type { SidebarTab } from "@/components/editor/editor-sidebar";
import { useEditor } from "@/components/editor/editor-store-context";
import { MobileAddPicture } from "@/components/editor/panels/mockup-properties";
import { SelectedProperties } from "@/components/editor/panels/properties-panel";
import { Button } from "@/components/ui/button";
import { ScrollArea } from "@/components/ui/scroll-area";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { endPictureTarget, useSidebarRequest } from "@/hooks/use-sidebar-tab";

const EDIT_TAB = "edit";

// The properties panel, which has the right-hand column on a desktop
const EDIT: SidebarTab = {
  icon: RiEqualizerLine,
  label: "Edit",
  panel: <SelectedProperties />,
  value: EDIT_TAB,
};

const MOBILE_TABS = [EDIT, ...TABS];

// The open tool's panel, docked above the tab bar so the page stays in
// view (and can be tapped and dragged) while it's used. The workspace above
// shrinks to make room, and refits the page if it was fitted.
export const MobileToolPanel = ({
  open,
  onClose,
}: {
  open: string;
  onClose: () => void;
}) => {
  const selectedIds = useEditor((state) => state.selectedIds);
  const tab = MOBILE_TABS.find((item) => item.value === open);
  if (!tab) {
    return null;
  }
  const title = tab === EDIT && selectedIds.length === 0 ? "Page" : tab.label;
  // Start Edit at the top for a new selection. Keep the picker scrolled
  // to the chosen item as selections change.
  const viewportKey =
    tab === EDIT ? JSON.stringify([tab.value, ...selectedIds]) : tab.value;

  return (
    <section
      aria-label={title}
      className="bg-background flex h-[45svh] shrink-0 flex-col border-t"
    >
      <header className="flex h-12 shrink-0 items-center justify-between border-b pr-1 pl-4">
        <h2 className="font-heading text-sm font-medium">{title}</h2>
        <Button
          variant="ghost"
          size="icon-lg"
          aria-label={`Close ${title}`}
          onClick={() => {
            // Closing the panel ends a "Replace picture"
            endPictureTarget();
            onClose();
          }}
        >
          <RiArrowDownSLine />
        </Button>
      </header>
      <ScrollArea key={viewportKey} className="min-h-0 flex-1">
        <div className="flex flex-col gap-6 p-4">{tab.panel}</div>
      </ScrollArea>
    </section>
  );
};

// Phones: the sidebar's tabs (and the properties panel, as Edit) along the
// bottom. A tab opens its panel above the bar; tapping it again closes it.
// Scrolls sideways when the tabs don't fit.
export const MobileTabBar = ({
  open,
  onOpenChange,
}: {
  open: string | null;
  onOpenChange: (open: string | null) => void;
}) => {
  const hasSelection = useEditor((state) => state.selectedIds.length > 0);

  // Another part of the editor asked for a tab, e.g. a mockup's "Replace
  // picture" opening Uploads (one asked for before this bar mounted
  // doesn't count)
  const request = useSidebarRequest();
  const handledRef = useRef(request);
  useEffect(() => {
    if (request && request !== handledRef.current) {
      handledRef.current = request;
      onOpenChange(request.tab);
    }
  }, [onOpenChange, request]);

  return (
    <nav
      aria-label="Tools"
      className="bg-background flex shrink-0 items-center border-t"
    >
      <div aria-live="polite" className="shrink-0">
        {open === EDIT_TAB ? null : <MobileAddPicture />}
      </div>
      {/* Keep the scrollbar height stable even on non-overlay scrollbars. */}
      <div className="min-w-0 flex-1 overflow-x-scroll p-1">
        <ToggleGroup
          aria-label="Tools"
          spacing={0.5}
          className="w-full"
          value={open ? [open] : []}
          onValueChange={(value) => {
            const [next = null] = value;
            // Leaving or closing the panel ends a "Replace picture"; opening
            // Uploads by hand never picks for a mockup
            endPictureTarget();
            onOpenChange(next);
          }}
        >
          {MOBILE_TABS.map((tab) => {
            const label = tab === EDIT && !hasSelection ? "Page" : tab.label;
            return (
              <ToggleGroupItem
                key={tab.value}
                value={tab.value}
                aria-label={label}
                className="relative h-14 min-w-15 flex-1 flex-col"
              >
                <tab.icon />
                <span className="text-xs">{label}</span>
                {tab.badge}
              </ToggleGroupItem>
            );
          })}
        </ToggleGroup>
      </div>
    </nav>
  );
};
