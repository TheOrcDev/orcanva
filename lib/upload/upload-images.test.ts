import { describe, expect, it, vi } from "vitest";

import {
  createDocument,
  createFrameElement,
  createMockupElement,
} from "@/lib/document/factories";
import { TEST_DEVICES, TEST_PHONE } from "@/lib/document/mockup-test-devices";
import type { DesignElement } from "@/lib/document/schema";
import { findElement, insertElement } from "@/lib/editor/document-ops";
import { createEditorStore, selectDocument } from "@/lib/editor/store";
import type { EditorAsset } from "@/lib/editor/store";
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
  it("fill the mockup they were dropped on when they finish", async () => {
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
