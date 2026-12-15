"use client";

import { useEffect, useRef } from "react";

import {
  useEditor,
  useEditorStoreApi,
} from "@/components/editor/editor-store-context";
import { ElementProperties } from "@/components/editor/panels/element-properties";
import { PageProperties } from "@/components/editor/panels/page-properties";
import { SelectionProperties } from "@/components/editor/panels/selection-properties";
import { ScrollArea } from "@/components/ui/scroll-area";
import { endsAdjusting } from "@/lib/editor/panel-adjusting";
import { selectDocument } from "@/lib/editor/store";

// Pressing or focusing a control in the panel (an element's, a
// multi-selection's or the page's properties) keeps a crop or picture
// adjustment under way first (lib/editor/panel-adjusting.ts)
const AdjustingEndsHere = ({ children }: { children: React.ReactNode }) => {
  const store = useEditorStoreApi();
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (!root) {
      return;
    }
    const end = (event: Event) => {
      if (endsAdjusting(event.target)) {
        store.getState().finishCrop(true);
      }
    };
    root.addEventListener("pointerdown", end, true);
    root.addEventListener("focusin", end, true);
    return () => {
      root.removeEventListener("pointerdown", end, true);
      root.removeEventListener("focusin", end, true);
    };
  }, [store]);
  return (
    <div ref={ref} className="contents">
      {children}
    </div>
  );
};

const SelectedPanel = () => {
  const selectedIds = useEditor((state) => state.selectedIds);
  const elements = useEditor((state) => selectDocument(state).elements);
  const selected = elements.filter((element) =>
    selectedIds.includes(element.id)
  );
  const [single] = selected;

  if (selected.length > 1) {
    return <SelectionProperties elements={selected} />;
  }
  if (single) {
    return <ElementProperties key={single.id} element={single} />;
  }
  return <PageProperties />;
};

// The selection's properties, or the page's when nothing is selected (also
// the Edit sheet on phones). Whichever it shows, using it keeps an
// adjustment under way first.
export const SelectedProperties = () => (
  <AdjustingEndsHere>
    <SelectedPanel />
  </AdjustingEndsHere>
);

export const PropertiesPanel = () => (
  <aside
    className="bg-background flex w-72 shrink-0 flex-col border-l"
    aria-label="Properties"
  >
    <ScrollArea className="min-h-0 flex-1">
      <div className="flex flex-col gap-6 p-4">
        <SelectedProperties />
      </div>
    </ScrollArea>
  </aside>
);
