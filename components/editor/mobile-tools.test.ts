import { isValidElement } from "react";
import type { ReactNode } from "react";
import { expect, it, vi } from "vitest";

import { MobileToolPanel } from "@/components/editor/mobile-tools";
import { ScrollArea } from "@/components/ui/scroll-area";

vi.mock("@/components/editor/editor-sidebar", () => ({
  TABS: [{ label: "Mockups", panel: null, value: "mockups" }],
}));
const selection = { selectedIds: [] as string[] };
vi.mock("@/components/editor/editor-store-context", () => ({
  useEditor: (select: (state: typeof selection) => unknown) =>
    select(selection),
}));
vi.mock("@/components/editor/panels/properties-panel", () => ({
  SelectedProperties: () => null,
}));
vi.mock("@/components/editor/panels/mockup-properties", () => ({
  MobileMockupHint: () => null,
}));

// React keeps the viewport (and scrollTop) when its type and key match.
const viewportKey = (open: string, selectedIds: string[] = []) => {
  selection.selectedIds = selectedIds;
  const panel: unknown = MobileToolPanel({ onClose: () => null, open });
  if (isValidElement<{ children: ReactNode[] }>(panel)) {
    for (const child of panel.props.children) {
      if (isValidElement(child) && child.type === ScrollArea) {
        return child.key;
      }
    }
  }
  throw new Error("Missing tool viewport");
};

it("opens Edit in a fresh viewport and keeps the viewport while editing", () => {
  const edit = viewportKey("edit");
  expect(edit).not.toBe(viewportKey("mockups"));
  expect(edit).toBe(viewportKey("edit"));
});

it("resets Edit for another mockup without resetting the picker on selection", () => {
  const first = viewportKey("edit", ["phone"]);
  expect(viewportKey("edit", ["laptop"])).not.toBe(first);
  expect(viewportKey("edit", [])).not.toBe(first);
  expect(viewportKey("edit", ["phone"])).toBe(first);
  expect(viewportKey("mockups", ["phone"])).toBe(
    viewportKey("mockups", ["laptop"])
  );
});
