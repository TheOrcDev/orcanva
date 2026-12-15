"use client";

import { useEffect, useRef } from "react";

import { useEditorStoreApi } from "@/components/editor/editor-store-context";
import { toast } from "@/components/ui/toast";
import { createMockupElement } from "@/lib/document/factories";
import { insertElement } from "@/lib/editor/document-ops";
import { stopIfOutdated } from "@/lib/editor/outdated";
import type { EditorStoreApi } from "@/lib/editor/store";
import { selectDocument } from "@/lib/editor/store";
import { findDevice } from "@/lib/mockups/catalog";
import type { DeviceMockup } from "@/lib/mockups/catalog";
import { isHandoffToken, takeMockup } from "@/lib/mockups/handoff";
import type { MockupHandoff } from "@/lib/mockups/handoff";
import { openMockupOf, putHandoffPicture } from "@/lib/mockups/handoff-target";
import type { HandoffTarget } from "@/lib/mockups/handoff-target";
import { HANDOFF_PARAM, MOCKUP_PARAM } from "@/lib/routes";
import { UploadError, prepareImage } from "@/lib/upload/prepare-image";
import { uploadImage } from "@/lib/upload/upload-images";

// An empty mockup to put the picture on: the page's own when it has one (a
// design made by "New design" on the mockups page), a new one in the middle
// otherwise. Returns where it is, for the picture to go there once it's
// uploaded, whatever page is on screen by then.
const placeMockup = (
  store: EditorStoreApi,
  device: DeviceMockup
): HandoffTarget => {
  const state = store.getState();
  const document = selectDocument(state);
  const pageId = state.activePageId;
  const existing = openMockupOf(document, device.id);
  if (existing) {
    state.select([existing.id]);
    return { deviceId: device.id, mockupId: existing.id, pageId };
  }
  const element = createMockupElement(
    { height: document.height, width: document.width },
    device
  );
  state.change((doc) => insertElement(doc, element));
  state.select([element.id]);
  return { deviceId: device.id, mockupId: element.id, pageId };
};

// Uploads the stashed picture into the design and puts it on the target
// mockup, or a new one beside it when that changed meanwhile
// (putHandoffPicture), as one undo step
const fillFromHandoff = async (
  store: EditorStoreApi,
  device: DeviceMockup,
  target: HandoffTarget,
  handoff: MockupHandoff
) => {
  store.getState().adjustUploads(1);
  try {
    const file = new File([handoff.blob], handoff.name, {
      type: handoff.blob.type,
    });
    const prepared = await prepareImage(file);
    const asset = await uploadImage(prepared, store.getState().designId);
    store.getState().addAsset(asset);
    putHandoffPicture(store, target, device, {
      assetId: asset.id,
      crop: handoff.crop,
      photo: { height: asset.height, width: asset.width },
    });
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

const handOver = async (
  store: EditorStoreApi,
  deviceId: string,
  token: string | null
) => {
  const device = findDevice(deviceId);
  if (!device) {
    return;
  }
  // Only the stash this URL names: another tab's picture for the same
  // device stays for its own design. No IndexedDB (some private windows) is
  // the same as no picture.
  const handoff = isHandoffToken(token)
    ? await takeMockup(token, device.id).catch(() => null)
    : null;
  const target = placeMockup(store, device);
  if (handoff) {
    await fillFromHandoff(store, device, target, handoff);
  }
};

// ?mockup=<device id>&handoff=<token> from "Use in a design" on the mockups
// page: puts the picture stashed under that token on the page's empty
// mockup of that device (or a new one), or just an empty mockup without a
// picture. The parameters go at once, without a navigation, so a reload
// doesn't add another.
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
    const token = url.searchParams.get(HANDOFF_PARAM);
    url.searchParams.delete(MOCKUP_PARAM);
    url.searchParams.delete(HANDOFF_PARAM);
    window.history.replaceState(null, "", url);
    handOver(store, deviceId, token).catch(() => null);
  }, [store]);
};
