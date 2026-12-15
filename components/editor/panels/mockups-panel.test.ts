import { describe, expect, it } from "vitest";

import { putImageOnDevice } from "@/components/editor/panels/mockups-panel";
import { createDocument, createImageElement } from "@/lib/document/factories";
import { TEST_PHONE } from "@/lib/document/mockup-test-devices";
import type { ImageElement } from "@/lib/document/schema";
import { findElement } from "@/lib/editor/document-ops";
import { createEditorStore, selectDocument } from "@/lib/editor/store";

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

// One page holding image a, as the server has it, being cropped
const setup = () => {
  const document = { ...createDocument(PAGE), elements: [photo()] };
  const store = createEditorStore({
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
