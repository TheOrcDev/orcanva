import { describe, expect, it, vi } from "vitest";

import {
  createDocument,
  createFrameElement,
  createMockupElement,
} from "@/lib/document/factories";
import {
  TEST_DEVICES,
  TEST_LAPTOP,
  TEST_PHONE,
} from "@/lib/document/mockup-test-devices";
import type { DesignElement } from "@/lib/document/schema";
import {
  findElement,
  insertElement,
  removeElements,
  updateElement,
} from "@/lib/editor/document-ops";
import { fillFrame } from "@/lib/editor/frames";
import { fillMockup, setMockupCrop } from "@/lib/editor/mockups";
import { createEditorStore, selectDocument } from "@/lib/editor/store";
import type { EditorAsset, EditorStoreApi } from "@/lib/editor/store";
import { uploadImagesToCanvas } from "@/lib/upload/upload-images";

const ASSET: EditorAsset = {
  height: 600,
  id: "8a5b3f4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
  name: "photo.png",
  sourceAssetId: null,
  url: "/photo.png",
  variant: null,
  width: 1200,
};

// The upload is already in the library: no storage round trip
vi.mock("@/lib/actions/assets", () => ({
  confirmUpload: vi.fn(),
  createUpload: vi.fn(() =>
    Promise.resolve({ asset: ASSET, status: "exists" })
  ),
}));

vi.mock("@/lib/upload/prepare-image", () => ({
  UploadError: class extends Error {},
  prepareImage: vi.fn((file: File) =>
    Promise.resolve({
      blob: file,
      height: ASSET.height,
      mimeType: "image/png",
      name: file.name,
      sha256: null,
      width: ASSET.width,
    })
  ),
}));

// Looked up when a test runs, after the devices exist
vi.mock("@/lib/mockups/catalog", () => ({
  findDevice: (id: string) => TEST_DEVICES.find((device) => device.id === id),
}));

const PAGE = { height: 720, width: 1280 };

const storeWith = (element: DesignElement) => {
  const store = createEditorStore({
    assets: [],
    designId: "d",
    document: createDocument(PAGE),
    hasThumbnail: false,
    libraryIds: [],
    name: "Test",
    role: "owner",
    viewer: null,
    visibility: "public",
  });
  store.getState().change((doc) => insertElement(doc, element));
  return store;
};

const file = new File(["x"], "photo.png", { type: "image/png" });

describe("uploads dropped on a target", () => {
  it("fill a mockup explicitly targeted from the panel", async () => {
    const mockup = createMockupElement(PAGE, TEST_PHONE);
    const store = storeWith(mockup);
    const failures = await uploadImagesToCanvas(
      store,
      [file],
      undefined,
      mockup.id
    );
    expect(failures).toEqual([]);
    const document = selectDocument(store.getState());
    expect(document.elements).toHaveLength(1);
    const filled = findElement(document, mockup.id);
    expect(filled).toMatchObject({
      assetId: ASSET.id,
      // A 2:1 picture on a 1:2 screen keeps its middle quarter
      crop: { height: 1, width: 0.25, x: 0.375, y: 0 },
      type: "mockup",
    });
    expect(store.getState().selectedIds).toEqual([mockup.id]);
  });

  it("keeps a file dropped over a mockup as a separate image", async () => {
    const mockup = createMockupElement(PAGE, TEST_PHONE);
    const store = storeWith(mockup);
    await uploadImagesToCanvas(store, [file], { x: 100, y: 100 }, mockup.id);
    expect(selectDocument(store.getState()).elements).toMatchObject([
      { assetId: null, id: mockup.id },
      { assetId: ASSET.id, type: "image" },
    ]);
  });

  it("still fill frames", async () => {
    const frame = createFrameElement(PAGE);
    const store = storeWith(frame);
    await uploadImagesToCanvas(store, [file], undefined, frame.id);
    const document = selectDocument(store.getState());
    expect(document.elements).toHaveLength(1);
    expect(findElement(document, frame.id)).toMatchObject({
      assetId: ASSET.id,
    });
  });

  it("land as images when the target went away meanwhile", async () => {
    const mockup = createMockupElement(PAGE, TEST_PHONE);
    const store = storeWith(mockup);
    await uploadImagesToCanvas(store, [file], undefined, "gone");
    const document = selectDocument(store.getState());
    expect(document.elements.map((element) => element.type)).toEqual([
      "mockup",
      "image",
    ]);
    expect(findElement(document, mockup.id)).toMatchObject({ assetId: null });
  });
});

const OTHER_ASSET = {
  height: 400,
  id: "5c6d7e8f-9a0b-4c1d-8e2f-3a4b5c6d7e8f",
  width: 300,
};

// A design of two pages, "d" (the first) and "p2", opened on "d" with
// `element` on it
const twoPagesWith = (element: DesignElement) => {
  const first = createDocument(PAGE);
  const second = createDocument(PAGE);
  const store = createEditorStore({
    assets: [],
    designId: "d",
    document: first,
    hasThumbnail: false,
    libraryIds: [],
    name: "Test",
    pages: [
      { document: first, id: "d", position: "a0" },
      { document: second, id: "p2", position: "a1" },
    ],
    role: "owner",
    viewer: null,
    visibility: "public",
  });
  store.getState().change((doc) => insertElement(doc, element));
  return store;
};

const elementsOn = (store: EditorStoreApi, pageId: string) =>
  store.getState().pages.find((page) => page.id === pageId)?.doc.document
    .elements ?? [];

const uploadFromPanelWhile = async (
  store: EditorStoreApi,
  targetId: string,
  meanwhile: () => void
) => {
  const upload = uploadImagesToCanvas(store, [file], undefined, targetId);
  meanwhile();
  expect(await upload).toEqual([]);
};

// Drops the file on `targetId`, runs `meanwhile` while it uploads, then
// waits for the upload to finish
const dropWhile = async (
  store: EditorStoreApi,
  targetId: string | undefined,
  meanwhile: () => void
) => {
  const upload = uploadImagesToCanvas(
    store,
    [file],
    { x: 100, y: 100 },
    targetId
  );
  meanwhile();
  expect(await upload).toEqual([]);
};

describe("uploads finishing after the viewer or the target moved on", () => {
  it("fill a mockup on the page the panel targeted after the viewer moved to another", async () => {
    const mockup = createMockupElement(PAGE, TEST_PHONE);
    const store = twoPagesWith(mockup);
    await uploadFromPanelWhile(store, mockup.id, () =>
      store.getState().setActivePage("p2")
    );
    expect(elementsOn(store, "d")).toMatchObject([
      { assetId: ASSET.id, id: mockup.id },
    ]);
    expect(elementsOn(store, "p2")).toStrictEqual([]);
    expect(store.getState().activePageId).toBe("p2");
    expect(store.getState().selectedIds).toStrictEqual([]);
    // One step: undo takes it back out, on its own page
    store.getState().setActivePage("d");
    store.getState().undo();
    expect(elementsOn(store, "d")).toMatchObject([
      { assetId: null, id: mockup.id },
    ]);
  });

  it("fill a frame on the page they were dropped on after the viewer moved to another", async () => {
    const frame = createFrameElement(PAGE);
    const store = twoPagesWith(frame);
    await dropWhile(store, frame.id, () =>
      store.getState().setActivePage("p2")
    );
    expect(elementsOn(store, "d")).toMatchObject([
      { assetId: ASSET.id, id: frame.id },
    ]);
    expect(elementsOn(store, "p2")).toStrictEqual([]);
  });

  it("land as images on the page they were dropped on, not the one on screen", async () => {
    const store = twoPagesWith(createFrameElement(PAGE));
    await dropWhile(store, undefined, () =>
      store.getState().setActivePage("p2")
    );
    expect(elementsOn(store, "d").map((element) => element.type)).toEqual([
      "frame",
      "image",
    ]);
    expect(elementsOn(store, "p2")).toStrictEqual([]);
  });

  it("leave a picture someone put on the mockup meanwhile, and add a mockup of their own", async () => {
    const mockup = createMockupElement(PAGE, TEST_PHONE);
    const store = twoPagesWith(mockup);
    await uploadFromPanelWhile(store, mockup.id, () =>
      store
        .getState()
        .change((doc) =>
          fillMockup(doc, mockup.id, OTHER_ASSET.id, OTHER_ASSET)
        )
    );
    const elements = elementsOn(store, "d");
    expect(elements).toHaveLength(2);
    expect(
      findElement(selectDocument(store.getState()), mockup.id)
    ).toMatchObject({ assetId: OTHER_ASSET.id });
    const [, added] = elements;
    expect(added).toMatchObject({
      assetId: ASSET.id,
      deviceId: TEST_PHONE.id,
      type: "mockup",
    });
    expect(store.getState().selectedIds).toStrictEqual([added?.id]);
  });

  it("leave a mockup someone locked meanwhile", async () => {
    const mockup = createMockupElement(PAGE, TEST_PHONE);
    const store = twoPagesWith(mockup);
    await uploadFromPanelWhile(store, mockup.id, () =>
      store
        .getState()
        .change((doc) => updateElement(doc, mockup.id, { locked: true }))
    );
    const elements = elementsOn(store, "d");
    expect(elements).toMatchObject([
      { assetId: null, id: mockup.id, locked: true },
      { assetId: ASSET.id, deviceId: TEST_PHONE.id, type: "mockup" },
    ]);
  });

  it("leave a mockup switched to another device meanwhile", async () => {
    const mockup = createMockupElement(PAGE, TEST_PHONE);
    const store = twoPagesWith(mockup);
    await uploadFromPanelWhile(store, mockup.id, () =>
      store
        .getState()
        .change((doc) =>
          updateElement(doc, mockup.id, { deviceId: TEST_LAPTOP.id })
        )
    );
    expect(elementsOn(store, "d")).toMatchObject([
      { assetId: null, deviceId: TEST_LAPTOP.id, id: mockup.id },
      { assetId: ASSET.id, deviceId: TEST_PHONE.id, type: "mockup" },
    ]);
  });

  it("put a mockup deleted meanwhile back as a new one, on its page", async () => {
    const mockup = createMockupElement(PAGE, TEST_PHONE);
    const store = twoPagesWith(mockup);
    await uploadFromPanelWhile(store, mockup.id, () => {
      store.getState().change((doc) => removeElements(doc, [mockup.id]));
      store.getState().setActivePage("p2");
    });
    const elements = elementsOn(store, "d");
    expect(elements).toMatchObject([
      { assetId: ASSET.id, deviceId: TEST_PHONE.id, type: "mockup" },
    ]);
    expect(elements[0]?.id).not.toBe(mockup.id);
    expect(elementsOn(store, "p2")).toStrictEqual([]);
  });

  it("leave a picture someone put in the frame meanwhile", async () => {
    const frame = createFrameElement(PAGE);
    const store = twoPagesWith(frame);
    await dropWhile(store, frame.id, () =>
      store.getState().change((doc) => fillFrame(doc, frame.id, OTHER_ASSET))
    );
    expect(elementsOn(store, "d")).toMatchObject([
      { assetId: OTHER_ASSET.id, id: frame.id },
      { assetId: ASSET.id, type: "image" },
    ]);
  });

  it("still replace the picture on a mockup no one changed", async () => {
    const mockup = createMockupElement(PAGE, TEST_PHONE, OTHER_ASSET.id);
    const store = twoPagesWith(mockup);
    await uploadFromPanelWhile(store, mockup.id, () => null);
    expect(elementsOn(store, "d")).toMatchObject([
      { assetId: ASSET.id, id: mockup.id },
    ]);
  });

  it("go on the page on screen when their page was deleted", async () => {
    const mockup = createMockupElement(PAGE, TEST_PHONE);
    const store = twoPagesWith(createFrameElement(PAGE));
    store.getState().setActivePage("p2");
    store.getState().change((doc) => insertElement(doc, mockup));
    await uploadFromPanelWhile(store, mockup.id, () =>
      store.getState().deletePage("p2")
    );
    expect(store.getState().activePageId).toBe("d");
    expect(elementsOn(store, "d")).toMatchObject([
      { type: "frame" },
      { assetId: ASSET.id, deviceId: TEST_PHONE.id, type: "mockup" },
    ]);
  });
});

const REFRAMED = { height: 0.5, width: 0.25, x: 0.5, y: 0.25 };

describe("uploads finishing after the target was reframed", () => {
  it("leave a mockup whose picture was reframed meanwhile, and add a mockup of their own", async () => {
    const mockup = createMockupElement(
      PAGE,
      TEST_PHONE,
      OTHER_ASSET.id,
      OTHER_ASSET
    );
    const store = twoPagesWith(mockup);
    await uploadFromPanelWhile(store, mockup.id, () =>
      store.getState().change((doc) => setMockupCrop(doc, mockup.id, REFRAMED))
    );
    expect(elementsOn(store, "d")).toMatchObject([
      { assetId: OTHER_ASSET.id, crop: REFRAMED, id: mockup.id },
      { assetId: ASSET.id, deviceId: TEST_PHONE.id, type: "mockup" },
    ]);
  });

  it("leave a frame whose picture was reframed meanwhile", async () => {
    const frame = createFrameElement(PAGE);
    const store = twoPagesWith(frame);
    store.getState().change((doc) => fillFrame(doc, frame.id, OTHER_ASSET));
    await dropWhile(store, frame.id, () =>
      store
        .getState()
        .change((doc) => updateElement(doc, frame.id, { crop: REFRAMED }))
    );
    expect(elementsOn(store, "d")).toMatchObject([
      { assetId: OTHER_ASSET.id, crop: REFRAMED, id: frame.id },
      { assetId: ASSET.id, type: "image" },
    ]);
  });

  it("leave a frame whose picture was mirrored or filtered meanwhile", async () => {
    const frame = createFrameElement(PAGE);
    const store = twoPagesWith(frame);
    store.getState().change((doc) => fillFrame(doc, frame.id, OTHER_ASSET));
    await dropWhile(store, frame.id, () =>
      store
        .getState()
        .change((doc) => updateElement(doc, frame.id, { flipX: true }))
    );
    expect(elementsOn(store, "d")).toMatchObject([
      { assetId: OTHER_ASSET.id, flipX: true, id: frame.id },
      { assetId: ASSET.id, type: "image" },
    ]);
  });
});

// A filled phone being reframed and an empty one the file was dropped on
const twoMockups = () => {
  const cropped = createMockupElement(
    PAGE,
    TEST_PHONE,
    OTHER_ASSET.id,
    OTHER_ASSET
  );
  const target = createMockupElement(PAGE, TEST_PHONE);
  const store = twoPagesWith(cropped);
  store.getState().change((doc) => insertElement(doc, target));
  return { cropped, store, target };
};

const adjust = (store: EditorStoreApi, id: string) => {
  store.getState().startCrop(id);
  store.getState().change((doc) => setMockupCrop(doc, id, REFRAMED));
};

const shownOn = (store: EditorStoreApi, pageId: string, id: string) =>
  elementsOn(store, pageId).find((element) => element.id === id);

describe("uploads for the mockup being adjusted", () => {
  it("replace its picture, keeping the reframe made while adjusting", async () => {
    const mockup = createMockupElement(
      PAGE,
      TEST_PHONE,
      OTHER_ASSET.id,
      OTHER_ASSET
    );
    const store = twoPagesWith(mockup);
    store.getState().startCrop(mockup.id);
    store.getState().change((doc) => setMockupCrop(doc, mockup.id, REFRAMED));
    await uploadFromPanelWhile(store, mockup.id, () => null);
    expect(store.getState().cropTargetId).toBeNull();
    // Filled in place, not a second mockup beside it
    expect(elementsOn(store, "d")).toMatchObject([
      { assetId: ASSET.id, id: mockup.id, type: "mockup" },
    ]);
  });
});

describe("uploads finishing while something else is being adjusted", () => {
  it("keep their picture when the adjustment is cancelled", async () => {
    const { cropped, store, target } = twoMockups();
    await uploadFromPanelWhile(store, target.id, () =>
      adjust(store, cropped.id)
    );
    expect(shownOn(store, "d", target.id)).toMatchObject({
      assetId: ASSET.id,
    });
    store.getState().finishCrop(false);
    expect(shownOn(store, "d", cropped.id)).toMatchObject({
      crop: cropped.crop,
    });
    expect(shownOn(store, "d", target.id)).toMatchObject({
      assetId: ASSET.id,
    });
    // The picture is a step of its own
    store.getState().undo();
    expect(shownOn(store, "d", target.id)).toMatchObject({ assetId: null });
    store.getState().redo();
    expect(shownOn(store, "d", target.id)).toMatchObject({
      assetId: ASSET.id,
    });
  });

  it("are undone apart from a kept adjustment", async () => {
    const { cropped, store, target } = twoMockups();
    await uploadFromPanelWhile(store, target.id, () =>
      adjust(store, cropped.id)
    );
    store.getState().finishCrop(true);
    store.getState().undo();
    expect(shownOn(store, "d", cropped.id)).toMatchObject({
      crop: cropped.crop,
    });
    expect(shownOn(store, "d", target.id)).toMatchObject({
      assetId: ASSET.id,
    });
    store.getState().undo();
    expect(shownOn(store, "d", target.id)).toMatchObject({ assetId: null });
    store.getState().redo();
    store.getState().redo();
    expect(shownOn(store, "d", cropped.id)).toMatchObject({ crop: REFRAMED });
    expect(shownOn(store, "d", target.id)).toMatchObject({
      assetId: ASSET.id,
    });
  });

  it("keep their picture on another page when an adjustment on screen is cancelled", async () => {
    const target = createMockupElement(PAGE, TEST_PHONE);
    const cropped = createMockupElement(
      PAGE,
      TEST_PHONE,
      OTHER_ASSET.id,
      OTHER_ASSET
    );
    const store = twoPagesWith(target);
    await uploadFromPanelWhile(store, target.id, () => {
      store.getState().setActivePage("p2");
      store.getState().change((doc) => insertElement(doc, cropped));
      adjust(store, cropped.id);
    });
    store.getState().finishCrop(false);
    expect(shownOn(store, "p2", cropped.id)).toMatchObject({
      crop: cropped.crop,
    });
    expect(shownOn(store, "d", target.id)).toMatchObject({
      assetId: ASSET.id,
    });
  });

  it("leave a target that's part of a change still under way", async () => {
    const { store, target } = twoMockups();
    // A drag of the target, cancelled after the upload lands
    await uploadFromPanelWhile(store, target.id, () => {
      store.getState().begin();
      store
        .getState()
        .change((doc) => updateElement(doc, target.id, { x: target.x + 50 }));
    });
    store.getState().rollback();
    const elements = elementsOn(store, "d");
    expect(shownOn(store, "d", target.id)).toMatchObject({
      assetId: null,
      x: target.x,
    });
    expect(elements).toHaveLength(3);
    expect(elements[2]).toMatchObject({
      assetId: ASSET.id,
      deviceId: TEST_PHONE.id,
      type: "mockup",
    });
  });
});
