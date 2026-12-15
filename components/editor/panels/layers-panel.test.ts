import { describe, expect, it } from "vitest";

import {
  dropLayer,
  patchLayers,
} from "@/components/editor/panels/layers-panel";
import { createBoxElement, createDocument } from "@/lib/document/factories";
import { updateElement } from "@/lib/editor/document-ops";
import { createEditorStore, selectDocument } from "@/lib/editor/store";

const PAGE = { height: 720, width: 1280 };

const box = (id: string) => ({ ...createBoxElement("rect", PAGE), id, x: 0 });

const setup = () => {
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
  // A crop of a under way, which has moved it
  store.getState().startCrop("a");
  store.getState().change((doc) => updateElement(doc, "a", { x: 5 }));
  return store;
};

type Store = ReturnType<typeof setup>;

const elements = (store: Store) => selectDocument(store.getState()).elements;
const find = (store: Store, id: string) =>
  elements(store).find((element) => element.id === id);

describe("the Layers panel during a crop", () => {
  it("keeps the crop before showing, hiding, locking or renaming a layer", () => {
    for (const patch of [
      { visible: false },
      { locked: true },
      { name: "Logo" },
    ] as const) {
      const store = setup();
      patchLayers(store, ["b"], patch);

      expect(store.getState().cropTargetId).toBeNull();
      expect(store.getState().held.size).toBe(0);
      expect(find(store, "b")).toMatchObject(patch);
      // Its own undo step, after the crop's
      store.getState().undo();
      expect(find(store, "b")).not.toMatchObject(patch);
      expect(find(store, "a")?.x).toBe(5);
    }
  });

  it("patches every member of a group as one step", () => {
    const store = setup();
    patchLayers(store, ["a", "b"], { visible: false });
    expect(elements(store).every((element) => !element.visible)).toBe(true);
    store.getState().undo();
    expect(elements(store).every((element) => element.visible)).toBe(true);
    expect(find(store, "a")?.x).toBe(5);
  });

  it("keeps the crop before reordering", () => {
    const store = setup();
    dropLayer(store, "a", "b");

    expect(store.getState().cropTargetId).toBeNull();
    expect(elements(store).map((element) => element.id)).toEqual(["b", "a"]);
    store.getState().undo();
    expect(elements(store).map((element) => element.id)).toEqual(["a", "b"]);
    expect(find(store, "a")?.x).toBe(5);
  });

  it("reorders the design as it is once the crop is kept", () => {
    const document = {
      ...createDocument(PAGE),
      elements: [box("a"), box("b"), box("c")],
    };
    const store = createEditorStore({
      assets: [],
      designId: "d",
      document,
      hasThumbnail: false,
      libraryIds: [],
      name: "Test",
      pages: [
        {
          document,
          id: "d",
          position: "a0",
          positions: { a: "a0", b: "a1", c: "a2" },
        },
      ],
      role: "owner",
      viewer: null,
      visibility: "public",
    });
    store.getState().startCrop("a");
    // Someone else brings a to the top, which waits for the crop to end
    store.getState().applyLiveElements([
      { data: box("a"), id: "a", page_id: "d", position: "a3" },
      { data: box("b"), id: "b", page_id: "d", position: "a1" },
      { data: box("c"), id: "c", page_id: "d", position: "a2" },
    ]);
    expect(elements(store).map((element) => element.id)).toEqual([
      "a",
      "b",
      "c",
    ]);

    // b dropped where c is, above it
    dropLayer(store, "b", "c");

    expect(store.getState().cropTargetId).toBeNull();
    expect(elements(store).map((element) => element.id)).toEqual([
      "c",
      "b",
      "a",
    ]);
  });

  it("leaves the crop running for a drop that can't happen", () => {
    const store = setup();
    dropLayer(store, "a", "a");
    expect(store.getState().cropTargetId).toBe("a");
  });
});
