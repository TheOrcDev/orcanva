import { describe, expect, it } from "vitest";

import {
  createDocument,
  createImageElement,
  createMockupElement,
} from "@/lib/document/factories";
import type { MockupElement } from "@/lib/document/schema";
import { findElement, insertElement } from "@/lib/editor/document-ops";
import { setMockupCrop } from "@/lib/editor/mockups";
import {
  fillAfterAdjusting,
  insertAfterAdjusting,
} from "@/lib/editor/outside-changes";
import { createEditorStore, selectDocument } from "@/lib/editor/store";
import type { EditorAsset, EditorStoreApi } from "@/lib/editor/store";
import { findDevice } from "@/lib/mockups/catalog";

const PAGE = { height: 720, width: 1280 };
const PICTURE_ID = "3f0e8a52-6c2b-4d4e-9a1f-1b2c3d4e5f60";
const PHOTO = { height: 1600, width: 900 };
const CROP = { height: 0.5, width: 0.5, x: 0.25, y: 0.25 };

const REPLACEMENT: EditorAsset = {
  height: 1200,
  id: "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d",
  name: "beach.jpg",
  sourceAssetId: null,
  url: "https://example.com/beach.jpg",
  variant: null,
  width: 800,
};

// A design with a filled phone on it, its picture being adjusted (panned
// to CROP) as "Adjust picture" does
const adjusting = () => {
  const device = findDevice("phone-front");
  if (!device) {
    throw new Error("No phone-front device");
  }
  const mockup = createMockupElement(PAGE, device, PICTURE_ID, PHOTO);
  const document = insertElement(createDocument(PAGE), mockup);
  const store = createEditorStore({
    assets: [REPLACEMENT],
    designId: "d",
    document,
    hasThumbnail: false,
    libraryIds: [REPLACEMENT.id],
    name: "Mockups",
    pages: [{ document, id: "d", position: "a0" }],
    role: "owner",
    viewer: null,
    visibility: "public",
  });
  store.getState().startCrop(mockup.id);
  store.getState().change((doc) => setMockupCrop(doc, mockup.id, CROP));
  return { before: mockup, id: mockup.id, store };
};

const mockupOf = (store: EditorStoreApi, id: string) =>
  findElement(selectDocument(store.getState()), id) as MockupElement;

describe("a picture from Uploads or a drop while a mockup's picture is adjusted", () => {
  it("replaces the picture as an undo step of its own that Cancel keeps", () => {
    const { before, id, store } = adjusting();

    fillAfterAdjusting(store, { id, type: "mockup" }, REPLACEMENT);
    // Escape or the toolbar's Cancel: nothing left of the adjustment to
    // take back, and not the replacement
    store.getState().finishCrop(false);

    expect(store.getState().cropTargetId).toBeNull();
    expect(mockupOf(store, id).assetId).toBe(REPLACEMENT.id);

    // Undo takes back the replacement, then the adjustment
    store.getState().undo();
    expect(mockupOf(store, id).assetId).toBe(PICTURE_ID);
    expect(mockupOf(store, id).crop).toStrictEqual(CROP);
    store.getState().undo();
    expect(mockupOf(store, id).crop).toStrictEqual(before.crop);
  });

  it("adds a new element as an undo step of its own that Cancel keeps", () => {
    const { before, id, store } = adjusting();

    const added = insertAfterAdjusting(store, (page) =>
      createImageElement(REPLACEMENT, page)
    );
    store.getState().finishCrop(false);

    const document = selectDocument(store.getState());
    expect(findElement(document, added.id)).toBeDefined();
    expect(store.getState().selectedIds).toStrictEqual([added.id]);
    expect(mockupOf(store, id).crop).toStrictEqual(CROP);

    store.getState().undo();
    expect(
      findElement(selectDocument(store.getState()), added.id)
    ).toBeUndefined();
    expect(mockupOf(store, id).crop).toStrictEqual(CROP);
    store.getState().undo();
    expect(mockupOf(store, id).crop).toStrictEqual(before.crop);
  });
});
