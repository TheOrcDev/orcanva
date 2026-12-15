"use client";

import {
  RiChat3Line,
  RiEmotionLine,
  RiImageLine,
  RiLayoutMasonryLine,
  RiShapesLine,
  RiSmartphoneLine,
  RiStackLine,
  RiText,
} from "@remixicon/react";
import type { RemixiconComponentType } from "@remixicon/react";
import { useState } from "react";
import type { ReactNode } from "react";

import {
  CommentsPanel,
  OpenCommentCount,
} from "@/components/editor/comments/comments-panel";
import { useEditorStoreApi } from "@/components/editor/editor-store-context";
import { GraphicsPanel } from "@/components/editor/panels/graphics-panel";
import { LayersPanel } from "@/components/editor/panels/layers-panel";
import { MockupPictureHint } from "@/components/editor/panels/mockup-properties";
import { MockupsPanel } from "@/components/editor/panels/mockups-panel";
import { ShapesPanel } from "@/components/editor/panels/shapes-panel";
import { TemplatesPanel } from "@/components/editor/panels/templates-panel";
import { TextPanel } from "@/components/editor/panels/text-panel";
import { UploadsPanel } from "@/components/editor/panels/uploads-panel";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { endPictureTarget, useSidebarRequest } from "@/hooks/use-sidebar-tab";

export interface SidebarTab {
  value: string;
  label: string;
  icon: RemixiconComponentType;
  panel: ReactNode;
  // Shown on the tab, e.g. how many comments are open
  badge?: ReactNode;
}

// Phones show the same tabs along the bottom (mobile-tools.tsx)
export const TABS: SidebarTab[] = [
  {
    icon: RiLayoutMasonryLine,
    label: "Templates",
    panel: <TemplatesPanel />,
    value: "templates",
  },
  {
    icon: RiSmartphoneLine,
    label: "Mockups",
    panel: <MockupsPanel />,
    value: "mockups",
  },
  {
    icon: RiImageLine,
    label: "Uploads",
    // The hint shows after a mockup's "Replace picture"
    panel: (
      <>
        <MockupPictureHint />
        <UploadsPanel />
      </>
    ),
    value: "uploads",
  },
  {
    icon: RiText,
    label: "Text",
    panel: <TextPanel />,
    value: "text",
  },
  {
    icon: RiShapesLine,
    label: "Shapes",
    panel: <ShapesPanel />,
    value: "shapes",
  },
  {
    icon: RiEmotionLine,
    label: "Graphics",
    panel: <GraphicsPanel />,
    value: "graphics",
  },
  {
    icon: RiStackLine,
    label: "Layers",
    panel: <LayersPanel />,
    value: "layers",
  },
  {
    badge: <OpenCommentCount />,
    icon: RiChat3Line,
    label: "Comments",
    panel: <CommentsPanel />,
    value: "comments",
  },
];

export const EditorSidebar = () => {
  // Opened from a link to a comment: its tab comes first
  const linked = useEditorStoreApi().getState().openThreadId !== null;
  // Templates sit on top as a place to start, but Uploads open first
  const [openTab, setOpenTab] = useState(linked ? "comments" : "uploads");
  // Another part of the editor asked for a tab (one asked for before this
  // sidebar mounted doesn't count)
  const request = useSidebarRequest();
  const [seen, setSeen] = useState(request);
  if (request !== seen) {
    setSeen(request);
    if (request) {
      setOpenTab(request.tab);
    }
  }
  return (
    <aside className="bg-background flex shrink-0 border-r" aria-label="Tools">
      <Tabs
        value={openTab}
        onValueChange={(value: string) => {
          // Leaving the tab ends a "Replace picture"; opening Uploads by
          // hand never picks for a mockup
          endPictureTarget();
          setOpenTab(value);
        }}
        orientation="vertical"
      >
        <div className="border-r p-2">
          <TabsList variant="line">
            {TABS.map((tab) => (
              <TabsTrigger
                key={tab.value}
                value={tab.value}
                className="relative flex-col"
                aria-label={tab.label}
              >
                <tab.icon />
                <span className="text-xs">{tab.label}</span>
                {tab.badge}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>
        {TABS.map((tab) => (
          <TabsContent key={tab.value} value={tab.value} className="w-72">
            <ScrollArea className="h-full">
              <div className="flex flex-col gap-6 p-4">{tab.panel}</div>
            </ScrollArea>
          </TabsContent>
        ))}
      </Tabs>
    </aside>
  );
};
