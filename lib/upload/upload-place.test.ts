import { describe, expect, it, vi } from "vitest";

import { createDocument, createMockupElement } from "@/lib/document/factories";
import { TEST_DEVICES, TEST_PHONE } from "@/lib/document/mockup-test-devices";
import type { MockupElement } from "@/lib/document/schema";
import {
  findElement,
  insertElement,
  updateElement,
} from "@/lib/editor/document-ops";
import { createEditorStore, selectDocument } from "@/lib/editor/store";
import type { EditorAsset, EditorStoreApi } from "@/lib/editor/store";
import { placeUpload, recordSpot } from "@/lib/upload/upload-place";

// Looked up when a test runs, after the devices exist
vi.mock("@/lib/mockups/catalog", () => ({
  findDevice: (id: string) => TEST_DEVICES.find((device) => device.id === id),
}));

const PAGE = { height: 720, width: 1280 };
const DROP_POINT = { x: 640, y: 360 };

const ASSET: EditorAsset = {
  height: 600,
  id: "8a5b3f4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b",
  name: "photo.png",
  sourceAssetId: null,
  url: "/photo.png",
  variant: null,
  width: 1200,
};

// A design with an empty phone on it, hidden or locked as given
const storeWithMockup = (look: Partial<MockupElement>) => {
  const mockup = { ...createMockupElement(PAGE, TEST_PHONE), ...look };
  const store = createEditorStore({
    assets: [ASSET],
    designId: "d",
    document: insertElement(createDocument(PAGE), mockup),
    hasThumbnail: false,
    libraryIds: [ASSET.id],
    name: "Test",
    role: "owner",
    viewer: null,
    visibility: "public",
  });
  return { id: mockup.id, store };
};

const mockupOf = (store: EditorStoreApi, id: string) =>
  findElement(selectDocument(store.getState()), id) as MockupElement;

describe("an upload for a hidden mockup", () => {
  it("fills it in place when uploaded from the panel (no drop point)", () => {
    const { id, store } = storeWithMockup({ visible: false });
    const spot = recordSpot(store, id);

    const result = placeUpload(store, spot, ASSET, ASSET.name, undefined);

    expect(result).toStrictEqual({ id, status: "placed" });
    expect(mockupOf(store, id)).toMatchObject({
      assetId: ASSET.id,
      visible: false,
    });
    expect(selectDocument(store.getState()).elements).toHaveLength(1);
  });

  it("doesn't fill it when it was dropped on the canvas", () => {
    // Visible under the pointer, then hidden while the upload ran
    const { id, store } = storeWithMockup({});
    const spot = recordSpot(store, id);
    store
      .getState()
      .change((doc) => updateElement(doc, id, { visible: false }));

    const result = placeUpload(store, spot, ASSET, ASSET.name, DROP_POINT);

    expect(result.status).toBe("placed");
    expect(result).not.toMatchObject({ id });
    expect(mockupOf(store, id).assetId).toBeNull();
    expect(selectDocument(store.getState()).elements).toHaveLength(2);
  });
});

describe("an upload for a locked mockup", () => {
  for (const [how, at] of [
    ["from the panel", undefined],
    ["dropped on the canvas", DROP_POINT],
  ] as const) {
    it(`doesn't fill it ${how}`, () => {
      const { id, store } = storeWithMockup({ locked: true });
      const spot = recordSpot(store, id);

      const result = placeUpload(store, spot, ASSET, ASSET.name, at);

      expect(result.status).toBe("placed");
      expect(result).not.toMatchObject({ id });
      expect(mockupOf(store, id).assetId).toBeNull();
    });
  }
});
