import { createElement } from "react";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { EditorStoreProvider } from "@/components/editor/editor-store-context";
import { SelectedProperties } from "@/components/editor/panels/properties-panel";
import { createBoxElement, createDocument } from "@/lib/document/factories";
import { createEditorStore } from "@/lib/editor/store";

// Each kind of properties as a stand-in that names itself, so the test
// sees where the panel puts it
vi.mock("@/components/editor/panels/element-properties", () => ({
  ElementProperties: () => createElement("section", null, "element"),
}));
vi.mock("@/components/editor/panels/selection-properties", () => ({
  SelectionProperties: () => createElement("section", null, "selection"),
}));
vi.mock("@/components/editor/panels/page-properties", () => ({
  PageProperties: () => createElement("section", null, "page"),
}));

const PAGE = { height: 720, width: 1280 };

const box = (id: string) => ({ ...createBoxElement("rect", PAGE), id });

const render = (selectedIds: string[]) => {
  const document = { ...createDocument(PAGE), elements: [box("a"), box("b")] };
  const store = createEditorStore({
    assets: [],
    designId: "d",
    document,
    hasThumbnail: false,
    libraryIds: [],
    name: "Test",
    pages: [
      { document, id: "d", position: "a0", positions: { a: "a0", b: "a1" } },
    ],
    role: "owner",
    viewer: null,
    visibility: "public",
  });
  store.setState({ selectedIds });
  // Rendering on the server reads the store's initial state
  const rendered = { ...store, getInitialState: store.getState };
  // The provider's children are passed after its props, as JSX would
  const props = { store: rendered } as ComponentProps<
    typeof EditorStoreProvider
  >;
  return renderToStaticMarkup(
    createElement(EditorStoreProvider, props, createElement(SelectedProperties))
  );
};

// The wrapper that keeps an adjustment under way when its contents are
// pressed or focused (lib/editor/panel-adjusting.ts)
const insideWrapper = (kind: string) =>
  `<div class="contents"><section>${kind}</section></div>`;

describe("the properties panel during an adjustment", () => {
  it("keeps it first from a multi-selection's properties (Lock all, align)", () => {
    expect(render(["a", "b"])).toBe(insideWrapper("selection"));
  });

  it("keeps it first from the page's properties", () => {
    expect(render([])).toBe(insideWrapper("page"));
  });

  it("keeps it first from one element's properties", () => {
    expect(render(["a"])).toBe(insideWrapper("element"));
  });
});
