"use client";

import { useEffect, useRef } from "react";

import { useEditorStoreApi } from "@/components/editor/editor-store-context";
import { toast } from "@/components/ui/toast";
import { createMockupElement } from "@/lib/document/factories";
import type { Size } from "@/lib/document/geometry";
import type { DesignDocument, ImageCrop } from "@/lib/document/schema";
import { findElement, insertElement } from "@/lib/editor/document-ops";
import { fillMockup, setMockupCrop } from "@/lib/editor/mockups";
import { stopIfOutdated } from "@/lib/editor/outdated";
import type { EditorStoreApi } from "@/lib/editor/store";
import { selectDocument } from "@/lib/editor/store";
import { findDevice } from "@/lib/mockups/catalog";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import { takeMockup } from "@/lib/mockups/handoff";
import type { MockupHandoff } from "@/lib/mockups/handoff";
import { MOCKUP_PARAM } from "@/lib/routes";
import { UploadError, prepareImage } from "@/lib/upload/prepare-image";
import { uploadImage } from "@/lib/upload/upload-images";

const pageOf = (document: DesignDocument): Size => ({
  height: document.height,
  width: document.width,
});

// The page's first mockup of that device with nothing on its screen
const emptyMockupOf = (document: DesignDocument, deviceId: string) =>
  document.elements.find(
    (element) =>
      element.type === "mockup" &&
      element.deviceId === deviceId &&
      element.assetId === null
  );

// An empty mockup to put the picture on: the page's own when it has one (a
// design made by /new/mockup), a new one in the middle otherwise
const placeMockup = (store: EditorStoreApi, device: DeviceMockup): string => {
  const state = store.getState();
  const document = selectDocument(state);
  const existing = emptyMockupOf(document, device.id);
  if (existing) {
    state.select([existing.id]);
    return existing.id;
  }
  const element = createMockupElement(pageOf(document), device);
  state.change((doc) => insertElement(doc, element));
  state.select([element.id]);
  return element.id;
};

// The picture on the mockup, framed as it was on the mockups page
const showPicture = (
  document: DesignDocument,
  id: string,
  assetId: string,
  photo: Size,
  crop: ImageCrop | null
): DesignDocument => {
  const filled = fillMockup(document, id, assetId, photo);
  return crop ? setMockupCrop(filled, id, crop) : filled;
};

// Uploads the stashed picture into the design and fills the mockup with
// it, as one undo step. A mockup deleted while the upload ran gets a new
// one, filled.
const fillFromHandoff = async (
  store: EditorStoreApi,
  device: DeviceMockup,
  mockupId: string,
  handoff: MockupHandoff
) => {
  store.getState().adjustUploads(1);
  try {
    const file = new File([handoff.blob], handoff.name, {
      type: handoff.blob.type,
    });
    const prepared = await prepareImage(file);
    const asset = await uploadImage(prepared, store.getState().designId);
    const state = store.getState();
    state.addAsset(asset);
    const photo = { height: asset.height, width: asset.width };
    const current = selectDocument(state);
    const fresh =
      findElement(current, mockupId)?.type === "mockup"
        ? null
        : createMockupElement(pageOf(current), device);
    const id = fresh?.id ?? mockupId;
    state.change((doc) =>
      showPicture(
        fresh ? insertElement(doc, fresh) : doc,
        id,
        asset.id,
        photo,
        handoff.crop
      )
    );
    state.select([id]);
  } catch (error) {
    // After a deploy the reload prompt says it all
    if (stopIfOutdated(store, error)) {
      return;
    }
    toast.add({
      description:
        error instanceof UploadError
          ? error.message
          : "Drop it on the mockup to try again.",
      title: "Could not add your picture",
      type: "error",
    });
  } finally {
    store.getState().adjustUploads(-1);
  }
};

const handOver = async (store: EditorStoreApi, deviceId: string) => {
  const device = findDevice(deviceId);
  if (!device) {
    return;
  }
  // No IndexedDB (some private windows) is the same as no picture
  const handoff = await takeMockup(device.id).catch(() => null);
  const mockupId = placeMockup(store, device);
  if (handoff) {
    await fillFromHandoff(store, device, mockupId, handoff);
  }
};

// ?mockup=<device id> from "Use in a design" on the mockups page: puts the
// picture stashed there on the page's empty mockup of that device (or a
// new one), or just an empty mockup without a picture. The parameter goes
// at once, without a navigation, so a reload doesn't add another.
export const useMockupHandoff = () => {
  const store = useEditorStoreApi();
  // Once per editor, Strict Mode's second effect run included
  const handled = useRef(false);

  useEffect(() => {
    if (handled.current) {
      return;
    }
    handled.current = true;
    const url = new URL(window.location.href);
    const deviceId = url.searchParams.get(MOCKUP_PARAM);
    if (deviceId === null) {
      return;
    }
    url.searchParams.delete(MOCKUP_PARAM);
    window.history.replaceState(null, "", url);
    handOver(store, deviceId).catch(() => null);
  }, [store]);
};
