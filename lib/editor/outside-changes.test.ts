import { describe, expect, it } from "vitest";

import {
  createDocument,
  createFrameElement,
  createImageElement,
  createMockupElement,
} from "@/lib/document/factories";
import type {
  DesignElement,
  ImageElement,
  MockupElement,
} from "@/lib/document/schema";
import {
  findElement,
  insertElement,
  removeElements,
} from "@/lib/editor/document-ops";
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
// to CROP unless `pan` is false) as "Adjust picture" does
const adjusting = (pan = true) => {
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
  if (pan) {
    store.getState().change((doc) => setMockupCrop(doc, mockup.id, CROP));
  }
  return { before: mockup, id: mockup.id, store };
};

const mockupOf = (store: EditorStoreApi, id: string) =>
  findElement(selectDocument(store.getState()), id) as MockupElement;

describe("a picture from Uploads or a drop while a mockup's picture is adjusted", () => {
  it("replaces the picture as an undo step of its own that Cancel keeps", () => {
    const { before, id, store } = adjusting();

    fillAfterAdjusting(
      store,
      { id, type: "mockup" },
      REPLACEMENT,
      undefined,
      "panel"
    );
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

// A collaborator's edit to the element arriving as a live row
const liveRow = (element: DesignElement) => ({
  data: element,
  id: element.id,
  position: "a0",
});

describe("a picture from the library for a target that stopped taking it", () => {
  it("adds it as an image of its own when the mockup was locked while its picture was adjusted", () => {
    // Not panned yet, so nothing of ours is waiting to be saved over it
    const { before, id, store } = adjusting(false);
    // The adjusted mockup is held: the lock waits for the adjustment to end
    store.getState().applyLiveElements([liveRow({ ...before, locked: true })]);
    expect(mockupOf(store, id).locked).toBe(false);

    const outcome = fillAfterAdjusting(
      store,
      { id, type: "mockup" },
      REPLACEMENT
    );

    // The locked mockup keeps its picture
    expect(mockupOf(store, id)).toMatchObject({
      assetId: PICTURE_ID,
      locked: true,
    });
    expect(outcome).toBe("inserted");
    const document = selectDocument(store.getState());
    const added = document.elements.find(
      (element): element is ImageElement =>
        element.type === "image" && element.assetId === REPLACEMENT.id
    );
    expect(added).toBeDefined();
    expect(store.getState().selectedIds).toStrictEqual([added?.id]);
  });

  it("places the image with the caller's fallback, when it gives one", () => {
    const { id, store } = adjusting();
    store.getState().change((doc) => removeElements(doc, [id]));
    let built: ImageElement | undefined;

    const outcome = fillAfterAdjusting(
      store,
      { id, type: "mockup" },
      REPLACEMENT,
      (page) => {
        built = createImageElement(REPLACEMENT, page, { x: 10, y: 20 });
        return built;
      }
    );

    expect(outcome).toBe("inserted");
    expect(built).toBeDefined();
    expect(
      findElement(selectDocument(store.getState()), built?.id ?? "")
    ).toStrictEqual(built);
  });

  it("fills a frame that still takes it, and reports it filled", () => {
    const { store } = adjusting();
    const frame = createFrameElement(PAGE);
    store.getState().change((doc) => insertElement(doc, frame));

    const outcome = fillAfterAdjusting(
      store,
      { id: frame.id, type: "frame" },
      REPLACEMENT
    );

    expect(outcome).toBe("filled");
    expect(
      findElement(selectDocument(store.getState()), frame.id)
    ).toMatchObject({ assetId: REPLACEMENT.id });
    // The target it filled is selected, not the caller's to remember
    expect(store.getState().selectedIds).toEqual([frame.id]);
  });

  it("places a library drop separately over a filled, unlocked mockup", () => {
    const { id, store } = adjusting();
    expect(fillAfterAdjusting(store, { id, type: "mockup" }, REPLACEMENT)).toBe(
      "inserted"
    );
    expect(mockupOf(store, id).assetId).toBe(PICTURE_ID);
    expect(selectDocument(store.getState()).elements.at(-1)).toMatchObject({
      assetId: REPLACEMENT.id,
      type: "image",
    });
  });

  it("reports a mockup that still takes a panel picture as filled", () => {
    const { id, store } = adjusting();
    expect(
      fillAfterAdjusting(
        store,
        { id, type: "mockup" },
        REPLACEMENT,
        undefined,
        "panel"
      )
    ).toBe("filled");
  });
});

// A design with an unadjusted, empty phone on it, hidden or locked as given
const storeWithMockup = (look: Partial<MockupElement>) => {
  const device = findDevice("phone-front");
  if (!device) {
    throw new Error("No phone-front device");
  }
  const mockup = { ...createMockupElement(PAGE, device), ...look };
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
  store.getState().select([mockup.id]);
  return { id: mockup.id, store };
};

const addedImages = (store: EditorStoreApi) =>
  selectDocument(store.getState()).elements.filter(
    (element) => element.type === "image"
  );

describe("a library picture for a hidden or locked mockup", () => {
  it("fills a hidden mockup in place when sent from Uploads (Replace picture)", () => {
    const { id, store } = storeWithMockup({ visible: false });

    const outcome = fillAfterAdjusting(
      store,
      { id, type: "mockup" },
      REPLACEMENT,
      undefined,
      "panel"
    );

    expect(outcome).toBe("filled");
    expect(mockupOf(store, id)).toMatchObject({
      assetId: REPLACEMENT.id,
      visible: false,
    });
    expect(addedImages(store)).toHaveLength(0);
    expect(store.getState().selectedIds).toStrictEqual([id]);
  });

  it("doesn't fill a hidden mockup from a drop on the canvas", () => {
    const { id, store } = storeWithMockup({ visible: false });

    const outcome = fillAfterAdjusting(
      store,
      { id, type: "mockup" },
      REPLACEMENT
    );

    expect(outcome).toBe("inserted");
    expect(mockupOf(store, id).assetId).toBeNull();
    expect(addedImages(store)).toHaveLength(1);
  });

  for (const aim of ["panel", "canvas"] as const) {
    it(`doesn't fill a locked mockup from the ${aim}`, () => {
      const { id, store } = storeWithMockup({ locked: true });

      const outcome = fillAfterAdjusting(
        store,
        { id, type: "mockup" },
        REPLACEMENT,
        undefined,
        aim
      );

      expect(outcome).toBe("inserted");
      expect(mockupOf(store, id).assetId).toBeNull();
      expect(addedImages(store)).toHaveLength(1);
    });
  }
});
