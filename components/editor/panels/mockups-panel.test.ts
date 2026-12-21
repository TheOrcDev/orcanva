import { createElement } from "react";
import type { ComponentProps } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";

import { PageNodeProvider } from "@/components/editor/canvas-context";
import { EditorStoreProvider } from "@/components/editor/editor-store-context";
import { MobileTabBar } from "@/components/editor/mobile-tools";
import { ElementProperties } from "@/components/editor/panels/element-properties";
import { MockupAppearanceProperties } from "@/components/editor/panels/mockup-properties";
import { putImageOnDevice } from "@/components/editor/panels/mockups-panel";
import {
  createDocument,
  createImageElement,
  createMockupElement,
} from "@/lib/document/factories";
import { TEST_PHONE } from "@/lib/document/mockup-test-devices";
import {
  MAX_PHOTO_EFFECT_SIZE,
  MAX_PHOTO_EFFECT_OFFSET,
} from "@/lib/document/schema";
import type { DesignElement, ImageElement } from "@/lib/document/schema";
import { findElement } from "@/lib/editor/document-ops";
import { createEditorStore, selectDocument } from "@/lib/editor/store";
import { DEFAULT_DEVICE } from "@/lib/mockups/catalog";

vi.mock("@/hooks/use-brand-kit", () => ({ useBrandKitChange: () => null }));
vi.mock("@/lib/actions/assets", () => ({}));
vi.mock("@/components/editor/editor-sidebar", () => ({ TABS: [] }));
vi.mock("@/components/editor/panels/properties-panel", () => ({
  SelectedProperties: () => null,
}));

const PAGE = { height: 720, width: 1280 };
const PHOTO = {
  height: 600,
  id: "8a5b3f4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
  width: 1200,
};

const photo = (locked = false): ImageElement => ({
  ...createImageElement(PHOTO, PAGE),
  id: "a",
  locked,
});

const storeWith = (item: DesignElement) => {
  const document = { ...createDocument(PAGE), elements: [item] };
  return createEditorStore({
    assets: [],
    designId: "d",
    document,
    hasThumbnail: false,
    libraryIds: [],
    name: "Test",
    pages: [{ document, id: "d", position: "a0", positions: { a: "a0" } }],
    role: "owner",
    viewer: null,
    visibility: "public",
  });
};

// One page holding image a, as the server has it, being cropped
const setup = () => {
  const store = storeWith(photo());
  store.getState().startCrop("a");
  return store;
};

type Store = ReturnType<typeof setup>;

const element = (store: Store) =>
  findElement(selectDocument(store.getState()), "a");

describe("picking a device in the Mockups tab during a crop", () => {
  it("puts the image on the device as a step of its own", () => {
    const store = setup();
    putImageOnDevice(store, "a", TEST_PHONE);
    expect(store.getState().cropTargetId).toBeNull();
    expect(element(store)?.type).toBe("mockup");
  });

  it("leaves the image as it is when a collaborator locked it meanwhile", () => {
    const store = setup();
    // Held while the image is cropped
    store
      .getState()
      .applyLiveElements([
        { data: photo(true), id: "a", page_id: "d", position: "a0" },
      ]);
    expect(element(store)?.locked).toBe(false);

    putImageOnDevice(store, "a", TEST_PHONE);

    expect(store.getState().cropTargetId).toBeNull();
    expect(element(store)).toMatchObject({ locked: true, type: "image" });
  });
});

describe("mockup properties", () => {
  it("keeps Add picture in the mobile tool row without resizing the canvas on selection", () => {
    const mockup = { ...createMockupElement(PAGE, DEFAULT_DEVICE), id: "a" };
    const render = (
      item: typeof mockup,
      selectedIds: string[],
      open: string | null = null
    ) => {
      const editor = storeWith(item);
      const initial = { ...editor.getState(), selectedIds, zoom: 0.25 };
      const props = {
        store: { ...editor, getInitialState: () => initial },
      } as ComponentProps<typeof EditorStoreProvider>;
      return renderToStaticMarkup(
        createElement(
          EditorStoreProvider,
          props,
          createElement(MobileTabBar, { onOpenChange: () => null, open })
        )
      );
    };
    const action = "Add picture";
    // Selection happens on touch-down. A row outside the nav would resize
    // the workspace before the first drag move, shifting the page.
    for (const open of [null, "mockups"]) {
      const bar = render(mockup, ["a"], open);
      const row = bar.slice(0, bar.indexOf(">"));
      expect(row.startsWith("<nav ")).toBe(true);
      expect(row).toContain(" flex ");
      expect(row).not.toContain("flex-col");
      const scroll = bar.indexOf("overflow-x-scroll");
      expect(scroll).toBeGreaterThan(0);
      expect(bar.slice(0, scroll)).toContain(action);
    }
    expect(render(mockup, ["a"], "edit")).not.toContain(action);
    expect(render({ ...mockup, locked: true }, ["a"])).not.toContain(action);
    expect(render({ ...mockup, visible: false }, ["a"])).not.toContain(action);
    expect(render({ ...mockup, assetId: PHOTO.id }, ["a"])).not.toContain(
      action
    );
    expect(render(mockup, [])).not.toContain(action);
    expect(render(mockup, ["a", "b"])).not.toContain(action);
  });
  it("keeps the effect sliders within the save limits on an oversized mockup", () => {
    const mockup = {
      ...createMockupElement(PAGE, DEFAULT_DEVICE),
      glow: { color: "#fff", size: 100 },
      height: 50_000,
      outline: { color: "#fff", width: 20 },
      shadow: { blur: 100, color: "#000", offsetX: 10, offsetY: -10 },
      width: 25_000,
    };
    const props = { store: setup() } as ComponentProps<
      typeof EditorStoreProvider
    >;
    const html = renderToStaticMarkup(
      createElement(
        EditorStoreProvider,
        props,
        createElement(MockupAppearanceProperties, { element: mockup })
      )
    );
    const ranges = [...html.matchAll(/<input[^>]*type="range"[^>]*>/gu)].map(
      ([input]) => [
        Number(/ min="(?<min>-?\d+)"/u.exec(input)?.groups?.min),
        Number(/ max="(?<max>\d+)"/u.exec(input)?.groups?.max),
      ]
    );
    expect(ranges).toEqual([
      [0, MAX_PHOTO_EFFECT_SIZE],
      [0, MAX_PHOTO_EFFECT_SIZE],
      [0, MAX_PHOTO_EFFECT_SIZE],
      [-MAX_PHOTO_EFFECT_OFFSET, MAX_PHOTO_EFFECT_OFFSET],
      [-MAX_PHOTO_EFFECT_OFFSET, MAX_PHOTO_EFFECT_OFFSET],
    ]);
  });
  for (const filled of [false, true]) {
    it(`offers device effects with a ${filled ? "filled" : "blank"} screen`, () => {
      const mockup = createMockupElement(
        PAGE,
        DEFAULT_DEVICE,
        filled ? PHOTO.id : null
      );
      const props = { store: setup() } as ComponentProps<
        typeof EditorStoreProvider
      >;
      const html = renderToStaticMarkup(
        createElement(
          EditorStoreProvider,
          props,
          createElement(
            PageNodeProvider,
            null,
            createElement(ElementProperties, { element: mockup })
          )
        )
      );
      const action = filled ? "Replace picture" : "Add picture";
      expect(html).toContain(action);
      expect(html.indexOf(action)).toBeLessThan(html.indexOf("Arrange"));
      expect(html).not.toContain("drop an image");
      for (const control of [
        "Effects",
        "Sticker",
        "Neon",
        "Outline",
        "Glow",
        "Drop shadow",
      ]) {
        expect(html).toContain(control);
      }
    });
  }
});
