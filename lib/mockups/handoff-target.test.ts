import { describe, expect, it } from "vitest";

import { createDocument, createMockupElement } from "@/lib/document/factories";
import type { MockupElement } from "@/lib/document/schema";
import { insertElement, updateElement } from "@/lib/editor/document-ops";
import { fillMockup, setMockupCrop } from "@/lib/editor/mockups";
import { createEditorStore, selectDocument } from "@/lib/editor/store";
import type { EditorStoreApi } from "@/lib/editor/store";
import { findDevice } from "@/lib/mockups/catalog";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import {
  handoffPlacement,
  placeHandoffMockup,
  putHandoffPicture,
} from "@/lib/mockups/handoff-target";
import type { HandoffTarget } from "@/lib/mockups/handoff-target";

const PAGE = { height: 720, width: 1280 };
const PICTURE_ID = "3f0e8a52-6c2b-4d4e-9a1f-1b2c3d4e5f60";
const OTHER_PICTURE_ID = "7a1b2c3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d";
const PHOTO = { height: 1600, width: 900 };
const CROP = { height: 0.5, width: 0.5, x: 0.25, y: 0.25 };

const deviceOf = (id: string): DeviceMockup => {
  const device = findDevice(id);
  if (!device) {
    throw new Error(`No device ${id}`);
  }
  return device;
};

const PHONE = deviceOf("phone-front");
const LAPTOP = deviceOf("laptop-front");

// A design of two pages, "d" (the first) and "p2", opened on "d"
const setup = () => {
  const first = createDocument(PAGE);
  const second = createDocument(PAGE);
  return createEditorStore({
    assets: [],
    designId: "d",
    document: first,
    hasThumbnail: false,
    libraryIds: [],
    name: "Mockups",
    pages: [
      { document: first, id: "d", position: "a0" },
      { document: second, id: "p2", position: "a1" },
    ],
    role: "owner",
    viewer: null,
    visibility: "public",
  });
};

// What the handoff does as it starts: an empty phone on the page on screen
const start = (store: EditorStoreApi): HandoffTarget => {
  const element = createMockupElement(PAGE, PHONE);
  store.getState().change((doc) => insertElement(doc, element));
  return {
    deviceId: PHONE.id,
    mockupId: element.id,
    pageId: store.getState().activePageId,
  };
};

const mockupsOn = (store: EditorStoreApi, pageId: string) =>
  (
    store
      .getState()
      .pages.find((page) => page.id === pageId)
      ?.doc.document.elements.filter(
        (element): element is MockupElement => element.type === "mockup"
      ) ?? []
  ).map(({ assetId, crop, deviceId, id }) => ({ assetId, crop, deviceId, id }));

const put = (store: EditorStoreApi, target: HandoffTarget) =>
  putHandoffPicture(store, target, PHONE, {
    assetId: PICTURE_ID,
    crop: CROP,
    photo: PHOTO,
  });

// Someone (a collaborator, the viewer) changes the target while the upload
// runs, on its page
const meanwhile = (
  store: EditorStoreApi,
  target: HandoffTarget,
  recipe: Parameters<ReturnType<EditorStoreApi["getState"]>["change"]>[0]
) => {
  const state = store.getState();
  const shown = state.activePageId;
  state.setActivePage(target.pageId);
  store.getState().change(recipe);
  store.getState().setActivePage(shown);
};

describe("putting a handed-over picture in place", () => {
  it("fills the target on the page on screen, and selects it", () => {
    const store = setup();
    const target = start(store);
    expect(put(store, target)).toBe(target.mockupId);
    expect(mockupsOn(store, "d")).toStrictEqual([
      {
        assetId: PICTURE_ID,
        crop: CROP,
        deviceId: PHONE.id,
        id: target.mockupId,
      },
    ]);
    expect(store.getState().selectedIds).toStrictEqual([target.mockupId]);
  });

  it("fills the target on its own page after the viewer moved to another", () => {
    const store = setup();
    const target = start(store);
    store.getState().setActivePage("p2");
    expect(put(store, target)).toBe(target.mockupId);
    expect(mockupsOn(store, "d")).toMatchObject([
      { assetId: PICTURE_ID, id: target.mockupId },
    ]);
    expect(mockupsOn(store, "p2")).toStrictEqual([]);
    expect(store.getState().activePageId).toBe("p2");
    expect(store.getState().selectedIds).toStrictEqual([]);
  });

  it("adds a mockup on the target's page, not the one on screen, when the target was deleted", () => {
    const store = setup();
    const target = start(store);
    store.getState().change((doc) => ({
      ...doc,
      elements: doc.elements.filter(
        (element) => element.id !== target.mockupId
      ),
    }));
    store.getState().setActivePage("p2");
    const id = put(store, target);
    expect(id).not.toBeNull();
    expect(id).not.toBe(target.mockupId);
    expect(mockupsOn(store, "d")).toMatchObject([
      { assetId: PICTURE_ID, crop: CROP, deviceId: PHONE.id, id },
    ]);
    expect(mockupsOn(store, "p2")).toStrictEqual([]);
  });

  it("leaves a picture someone put on the target meanwhile", () => {
    const store = setup();
    const target = start(store);
    store.getState().setActivePage("p2");
    meanwhile(store, target, (doc) =>
      fillMockup(doc, target.mockupId, OTHER_PICTURE_ID, PHOTO)
    );
    const id = put(store, target);
    const mockups = mockupsOn(store, "d");
    expect(mockups).toHaveLength(2);
    expect(
      mockups.find((mockup) => mockup.id === target.mockupId)
    ).toMatchObject({ assetId: OTHER_PICTURE_ID });
    expect(mockups.find((mockup) => mockup.id === id)).toMatchObject({
      assetId: PICTURE_ID,
    });
  });

  it("doesn't put the picture, or its crop, on a target switched to another device", () => {
    const store = setup();
    const target = start(store);
    meanwhile(store, target, (doc) =>
      updateElement(doc, target.mockupId, { deviceId: LAPTOP.id })
    );
    const id = put(store, target);
    expect(id).not.toBe(target.mockupId);
    const mockups = mockupsOn(store, "d");
    expect(
      mockups.find((mockup) => mockup.id === target.mockupId)
    ).toMatchObject({ assetId: null, crop: null, deviceId: LAPTOP.id });
    expect(mockups.find((mockup) => mockup.id === id)).toMatchObject({
      assetId: PICTURE_ID,
      crop: CROP,
      deviceId: PHONE.id,
    });
  });

  it("leaves a target someone locked", () => {
    const store = setup();
    const target = start(store);
    meanwhile(store, target, (doc) =>
      updateElement(doc, target.mockupId, { locked: true })
    );
    const id = put(store, target);
    expect(id).not.toBe(target.mockupId);
    expect(
      mockupsOn(store, "d").find((mockup) => mockup.id === target.mockupId)
    ).toMatchObject({ assetId: null });
  });

  it("puts it on the page on screen when the target's page is gone", () => {
    const store = setup();
    store.getState().setActivePage("p2");
    const target = start(store);
    store.getState().deletePage("p2");
    expect(store.getState().activePageId).toBe("d");
    const id = put(store, target);
    expect(mockupsOn(store, "d")).toMatchObject([{ assetId: PICTURE_ID, id }]);
  });
});

// A filled phone on the target's page, being reframed
const adjustAnother = (store: EditorStoreApi) => {
  const other = createMockupElement(PAGE, PHONE, OTHER_PICTURE_ID, PHOTO);
  store.getState().change((doc) => insertElement(doc, other));
  store.getState().startCrop(other.id);
  store.getState().change((doc) => setMockupCrop(doc, other.id, CROP));
  return other;
};

const mockupOn = (store: EditorStoreApi, pageId: string, id: string) =>
  mockupsOn(store, pageId).find((mockup) => mockup.id === id);

describe("a handed-over picture landing while something is being adjusted", () => {
  it("keeps the picture when the adjustment is cancelled", () => {
    const store = setup();
    const target = start(store);
    const other = adjustAnother(store);
    expect(put(store, target)).toBe(target.mockupId);
    store.getState().finishCrop(false);
    expect(mockupOn(store, "d", other.id)).toMatchObject({
      crop: other.crop,
    });
    expect(mockupOn(store, "d", target.mockupId)).toMatchObject({
      assetId: PICTURE_ID,
      crop: CROP,
    });
    // A step of its own, before the empty phone was added
    store.getState().undo();
    expect(mockupOn(store, "d", target.mockupId)).toMatchObject({
      assetId: null,
    });
    store.getState().redo();
    expect(mockupOn(store, "d", target.mockupId)).toMatchObject({
      assetId: PICTURE_ID,
    });
  });

  it("keeps the picture when an adjustment on the page on screen is cancelled", () => {
    const store = setup();
    const target = start(store);
    store.getState().setActivePage("p2");
    const other = adjustAnother(store);
    expect(put(store, target)).toBe(target.mockupId);
    store.getState().finishCrop(false);
    expect(mockupOn(store, "p2", other.id)).toMatchObject({
      crop: other.crop,
    });
    expect(mockupOn(store, "d", target.mockupId)).toMatchObject({
      assetId: PICTURE_ID,
    });
  });

  it("is undone after a kept adjustment", () => {
    const store = setup();
    const target = start(store);
    const other = adjustAnother(store);
    put(store, target);
    store.getState().finishCrop(true);
    store.getState().undo();
    expect(mockupOn(store, "d", other.id)).toMatchObject({
      crop: other.crop,
    });
    expect(mockupOn(store, "d", target.mockupId)).toMatchObject({
      assetId: PICTURE_ID,
    });
    store.getState().undo();
    expect(mockupOn(store, "d", target.mockupId)).toMatchObject({
      assetId: null,
    });
  });

  it("leaves a target that a change under way has changed", () => {
    const store = setup();
    const target = start(store);
    const [placed] = selectDocument(store.getState()).elements;
    // A drag of the target, cancelled after the picture lands
    store.getState().begin();
    store
      .getState()
      .change((doc) =>
        updateElement(doc, target.mockupId, { x: (placed?.x ?? 0) + 50 })
      );
    const id = put(store, target);
    expect(id).not.toBe(target.mockupId);
    store.getState().rollback();
    expect(mockupOn(store, "d", target.mockupId)).toMatchObject({
      assetId: null,
    });
    expect(selectDocument(store.getState()).elements[0]).toMatchObject({
      x: placed?.x,
    });
    expect(mockupOn(store, "d", id ?? "")).toMatchObject({
      assetId: PICTURE_ID,
    });
  });
});

describe("the empty mockup a handoff starts with", () => {
  it("is a step of its own while another picture is being adjusted", () => {
    const store = setup();
    const other = adjustAnother(store);
    const target = placeHandoffMockup(store, PHONE);
    expect(target.pageId).toBe("d");
    expect(target.mockupId).not.toBe(other.id);
    store.getState().finishCrop(false);
    expect(mockupOn(store, "d", other.id)).toMatchObject({
      crop: other.crop,
    });
    expect(mockupOn(store, "d", target.mockupId)).toMatchObject({
      assetId: null,
      deviceId: PHONE.id,
    });
  });

  it("is the page's own empty mockup of that device when it has one", () => {
    const store = setup();
    const existing = start(store);
    const elements = selectDocument(store.getState()).elements.length;
    expect(placeHandoffMockup(store, PHONE)).toStrictEqual(existing);
    expect(selectDocument(store.getState()).elements).toHaveLength(elements);
    expect(store.getState().selectedIds).toStrictEqual([existing.mockupId]);
  });
});

describe("handoff placement", () => {
  it("keeps to the target's page whatever page is on screen", () => {
    const store = setup();
    const target = start(store);
    store.getState().setActivePage("p2");
    const { activePageId, pages } = store.getState();
    expect(handoffPlacement(pages, activePageId, target)).toStrictEqual({
      mockupId: target.mockupId,
      pageId: "d",
    });
    expect(
      handoffPlacement(pages, activePageId, { ...target, mockupId: "gone" })
    ).toStrictEqual({ mockupId: null, pageId: "d" });
  });
});
