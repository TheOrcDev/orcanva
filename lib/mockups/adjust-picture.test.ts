import { describe, expect, it } from "vitest";

import {
  createDocument,
  createMockupElement,
  createBoxElement,
} from "@/lib/document/factories";
import type { MockupElement } from "@/lib/document/schema";
import {
  findElement,
  insertElement,
  removeElements,
} from "@/lib/editor/document-ops";
import { clearMockup, setMockupCrop, switchDevice } from "@/lib/editor/mockups";
import { createEditorStore, selectDocument } from "@/lib/editor/store";
import type { EditorStoreApi } from "@/lib/editor/store";
import {
  changeAfterAdjusting,
  preloadOnce,
  startAdjusting,
} from "@/lib/mockups/adjust-picture";
import type { Preload } from "@/lib/mockups/adjust-picture";
import { findDevice } from "@/lib/mockups/catalog";
import type { DeviceMockup } from "@/lib/mockups/catalog";

const PAGE = { height: 720, width: 1280 };
const PICTURE_ID = "3f0e8a52-6c2b-4d4e-9a1f-1b2c3d4e5f60";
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

// A design with a filled phone on it
const setup = () => {
  const mockup = createMockupElement(PAGE, PHONE, PICTURE_ID, PHOTO);
  const document = insertElement(createDocument(PAGE), mockup);
  const store = createEditorStore({
    assets: [],
    designId: "d",
    document,
    hasThumbnail: false,
    libraryIds: [],
    name: "Mockups",
    pages: [{ document, id: "d", position: "a0" }],
    role: "owner",
    viewer: null,
    visibility: "public",
  });
  return { id: mockup.id, store };
};

const mockupOf = (store: EditorStoreApi, id: string) =>
  findElement(selectDocument(store.getState()), id) as MockupElement;

// A preload that finishes (or fails) when the test says so
const deferred = () => {
  let fetch = Promise.withResolvers<null>();
  let fetches = 0;
  const controls = preloadOnce(() => {
    fetches += 1;
    fetch = Promise.withResolvers<null>();
    return fetch.promise;
  });
  return {
    controls,
    fail: () => fetch.reject(new Error("chunk failed")),
    fetches: () => fetches,
    finish: () => fetch.resolve(null),
  };
};

const LOADED: Preload = { done: () => true, load: () => Promise.resolve() };

describe("changes from a mockup's panel while its picture is adjusted", () => {
  it("keep a device switch when the adjustment is cancelled", () => {
    const { id, store } = setup();
    const before = mockupOf(store, id);
    store.getState().startCrop(id);
    store.getState().change((doc) => setMockupCrop(doc, id, CROP));

    changeAfterAdjusting(store, (doc) => switchDevice(doc, id, LAPTOP));
    // Cancel (Escape) now has nothing left to take back
    store.getState().finishCrop(false);

    expect(store.getState().cropTargetId).toBeNull();
    expect(mockupOf(store, id).deviceId).toBe(LAPTOP.id);

    // Two undo steps: the switch, then the adjustment
    store.getState().undo();
    expect(mockupOf(store, id).deviceId).toBe(PHONE.id);
    expect(mockupOf(store, id).crop).toStrictEqual(CROP);
    store.getState().undo();
    expect(mockupOf(store, id).crop).toStrictEqual(before.crop);
  });

  it("keep removing the picture when the adjustment is cancelled", () => {
    const { id, store } = setup();
    store.getState().startCrop(id);
    store.getState().change((doc) => setMockupCrop(doc, id, CROP));

    changeAfterAdjusting(store, (doc) => clearMockup(doc, id));
    store.getState().finishCrop(false);

    expect(mockupOf(store, id).assetId).toBeNull();
    store.getState().undo();
    expect(mockupOf(store, id).assetId).toBe(PICTURE_ID);
    expect(mockupOf(store, id).crop).toStrictEqual(CROP);
  });
});

describe("preloadOnce", () => {
  it("fetches once for everyone waiting, and again after a failure", async () => {
    const load = deferred();
    const first = load.controls.load();
    const second = load.controls.load();
    expect(load.fetches()).toBe(1);
    load.fail();
    await expect(first).rejects.toThrow("chunk failed");
    await expect(second).rejects.toThrow("chunk failed");
    expect(load.controls.done()).toBe(false);

    const retry = load.controls.load();
    expect(load.fetches()).toBe(2);
    load.finish();
    await retry;
    expect(load.controls.done()).toBe(true);
    await load.controls.load();
    expect(load.fetches()).toBe(2);
  });
});

describe("startAdjusting", () => {
  it("waits for a mockup's controls before crop mode starts", async () => {
    const { id, store } = setup();
    const load = deferred();
    const started = startAdjusting(store, id, load.controls);
    expect(store.getState().cropTargetId).toBeNull();

    load.finish();
    await expect(started).resolves.toBe(true);
    expect(store.getState().cropTargetId).toBe(id);
  });

  it("starts at once when the controls are loaded, or for other elements", async () => {
    const { id, store } = setup();
    await startAdjusting(store, id, LOADED);
    expect(store.getState().cropTargetId).toBe(id);
    store.getState().finishCrop(true);

    const rect = createBoxElement("rect", PAGE);
    store.getState().change((doc) => insertElement(doc, rect));
    const pending = startAdjusting(store, rect.id, deferred().controls);
    expect(store.getState().cropTargetId).toBe(rect.id);
    await expect(pending).resolves.toBe(true);
  });

  it("doesn't start when the controls fail to load", async () => {
    const { id, store } = setup();
    const load = deferred();
    const started = startAdjusting(store, id, load.controls);
    load.fail();
    await expect(started).resolves.toBe(false);
    expect(store.getState().cropTargetId).toBeNull();
  });

  it("doesn't start when the mockup changed or something else began meanwhile", async () => {
    const changes: ((store: EditorStoreApi, id: string) => void)[] = [
      (store, id) =>
        store.getState().change((doc) => removeElements(doc, [id])),
      (store, id) => store.getState().change((doc) => clearMockup(doc, id)),
      (store) => store.getState().setCommentMode(true),
      (store) => store.getState().startPageCrop(),
    ];
    const outcomes = await Promise.all(
      changes.map(async (change) => {
        const { id, store } = setup();
        const load = deferred();
        const started = startAdjusting(store, id, load.controls);
        change(store, id);
        load.finish();
        return {
          cropping: store.getState().cropTargetId,
          started: await started,
        };
      })
    );
    for (const outcome of outcomes) {
      expect(outcome).toStrictEqual({ cropping: null, started: false });
    }
  });
});
